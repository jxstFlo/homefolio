import { text } from '@sveltejs/kit';
import { z } from 'zod';
import { getDb } from '#lib/server/db.ts';
import { notifyAfterBooking } from '#lib/server/push/after-booking.ts';
import { verifyApiToken } from '#lib/server/services/api-tokens.ts';
import { receiveWalletPayments } from '#lib/server/services/wallet-payments.ts';
import { walletAnswer } from '#lib/server/wallet-answer.ts';
import type { RequestHandler } from './$types';
import { t } from '#lib/i18n/shortcuts/index.ts';

const schema = z.object({ zahlungen: z.string() });

/**
 * Payments with the phone, from an automation of the iPhone. It always
 * sends its whole list, so a payment without connection arrives with the next one; what is known
 * already is skipped. Answers with one sentence for the notification.
 */
export const POST: RequestHandler = async ({ request }) => {
	const db = getDb();
	if (!verifyApiToken(db, request.headers.get('authorization'))) {
		return text(t.badKey, { status: 401 });
	}
	const parsed = schema.safeParse(await request.json().catch(() => null));
	const list = parsed.success ? parsed.data.zahlungen : '';
	// e.g. only the name of the file instead of its content
	if (!list.includes(';')) {
		return text(t.noList, { status: 400 });
	}
	const result = receiveWalletPayments(db, list);
	if (result.booked.length > 0) notifyAfterBooking(db);
	return text(walletAnswer(db, result), {
		status: result.booked.length + result.waiting > 0 ? 201 : 200
	});
};
