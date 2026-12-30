import { json } from '@sveltejs/kit';
import { getDb } from '#lib/server/db.ts';
import { payeeStats, payeeSuggestions } from '#lib/server/services/transactions.ts';
import type { RequestHandler } from './$types';

/**
 * Payee suggestions for the booking form. Without `q`: the whole precomputed list, which the
 * form ranks on every keystroke itself. With `q`: the ranked top five.
 */
export const GET: RequestHandler = ({ url }) => {
	const db = getDb();
	const q = url.searchParams.get('q');
	return json(q === null ? payeeStats(db) : payeeSuggestions(db, q));
};
