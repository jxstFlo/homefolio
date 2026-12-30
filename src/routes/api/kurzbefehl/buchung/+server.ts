import { text } from '@sveltejs/kit';
import { getDb } from '#lib/server/db.ts';
import { notifyAfterBooking } from '#lib/server/push/after-booking.ts';
import { verifyApiToken } from '#lib/server/services/api-tokens.ts';
import { getCategory } from '#lib/server/services/categories.ts';
import {
	createTransaction,
	TransactionValidationError
} from '#lib/server/services/transactions.ts';
import { shortcutBooking } from '#lib/server/shortcut-booking.ts';
import { formatCents } from '#lib/money/index.ts';
import type { RequestHandler } from './$types';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t } from '#lib/i18n/shortcuts/index.ts';

/**
 * "Ausgabe buchen" from an iOS Shortcut.
 * Answers with one sentence of plain text that the Shortcut shows as a notification.
 */
export const POST: RequestHandler = async ({ request }) => {
	const db = getDb();
	if (!verifyApiToken(db, request.headers.get('authorization'))) {
		return text(t.badKey, { status: 401 });
	}
	const type = request.headers.get('content-type') ?? '';
	let body: unknown;
	try {
		body = type.includes('application/json')
			? await request.json()
			: Object.fromEntries(await request.formData());
	} catch {
		return text(t.unreadable, { status: 400 });
	}
	const result = shortcutBooking(db, body);
	if (!result.ok) return text(result.error, { status: 400 });
	try {
		createTransaction(db, result.input);
	} catch (e) {
		if (e instanceof TransactionValidationError) {
			return text(Object.values(e.errors)[0] ?? t.notBooked, { status: 400 });
		}
		throw e;
	}
	notifyAfterBooking(db);
	const category = result.input.categoryId ? getCategory(db, result.input.categoryId) : undefined;
	const what = [category?.name, result.input.payee].filter(Boolean).join(' · ');
	const verb = result.input.type === 'income' ? commonTexts.income : commonTexts.expense;
	return text(t.booked(verb, formatCents(result.input.amountCents), what), { status: 201 });
};
