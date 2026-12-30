import { getDb } from '#lib/server/db.ts';
import { emptyTransactionValues, transactionFormOptions } from '#lib/server/transaction-form.ts';
import type { PageServerLoad } from './$types';

// Booking entry behind the app lock (offline). It is kept by the service worker while the app is
// unlocked and shown offline from there; it carries only account and category names – no
// balances, no bookings. While locked, the server sends /sperre instead (hooks.server.ts).
export const load: PageServerLoad = () => {
	const db = getDb();
	return { values: emptyTransactionValues(db), ...transactionFormOptions(db) };
};
