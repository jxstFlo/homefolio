import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { implausibleDate, isPlausibleDate } from '#lib/dates.ts';
import { isUuid } from '#lib/ids.ts';
import { cents, MAX_AMOUNT_CENTS } from '#lib/money/index.ts';
import { getDb } from '#lib/server/db.ts';
import { notifyAfterBooking } from '#lib/server/push/after-booking.ts';
import { fieldErrors } from '#lib/server/forms.ts';
import {
	createTransaction,
	TransactionValidationError
} from '#lib/server/services/transactions.ts';
import { afterWalletBooking } from '#lib/server/services/wallet-payments.ts';
import type { RequestHandler } from './$types';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t as formsTexts } from '#lib/i18n/forms/index.ts';
import { t } from '#lib/i18n/bookings/index.ts';

const id = z.string().refine(isUuid, { error: () => commonTexts.badId });

const schema = z.object({
	id,
	type: z.enum(['expense', 'income', 'transfer']),
	accountId: id,
	toAccountId: id.nullish(),
	date: z.string().refine(isPlausibleDate, { error: implausibleDate }),
	/** Positive integer in cents – never a float. */
	amountCents: z
		.number()
		.int()
		.positive()
		.max(MAX_AMOUNT_CENTS, { error: () => formsTexts.amountTooLarge }),
	categoryId: id.nullish(),
	payee: z.string().max(120).nullish(),
	note: z.string().max(500).nullish(),
	tags: z.array(z.string().max(40)).max(20).optional(),
	source: z.enum(['quick', 'offline']).default('quick')
});

/**
 * Creates a booking from JSON. Idempotent: the client generates the id (UUID v7); sending
 * the same booking again answers 200 instead of 201 and books nothing (offline queue).
 */
export const POST: RequestHandler = async ({ request }) => {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ errors: { _form: t.invalidRequest } }, { status: 400 });
	}
	const parsed = schema.safeParse(body);
	if (!parsed.success) return json({ errors: fieldErrors(parsed.error) }, { status: 400 });
	try {
		const result = createTransaction(getDb(), {
			...parsed.data,
			amountCents: cents(parsed.data.amountCents)
		});
		if (result.created) {
			afterWalletBooking(getDb(), result.id);
			notifyAfterBooking(getDb());
		}
		return json({ id: result.id, created: result.created }, { status: result.created ? 201 : 200 });
	} catch (e) {
		if (e instanceof TransactionValidationError) return json({ errors: e.errors }, { status: 400 });
		throw e;
	}
};
