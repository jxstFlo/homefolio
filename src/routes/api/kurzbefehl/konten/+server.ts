import { text } from '@sveltejs/kit';
import { getDb } from '#lib/server/db.ts';
import { listAccounts } from '#lib/server/services/accounts.ts';
import { verifyApiToken } from '#lib/server/services/api-tokens.ts';
import type { RequestHandler } from './$types';
import { t } from '#lib/i18n/shortcuts/index.ts';

/** Account names, one per line – for an optional account choice in Shortcuts. */
export const GET: RequestHandler = ({ request }) => {
	const db = getDb();
	if (!verifyApiToken(db, request.headers.get('authorization'))) {
		return text(t.badKey, { status: 401 });
	}
	const names = listAccounts(db)
		.filter((account) => account.type !== 'asset' && account.type !== 'loan')
		.map((account) => account.name);
	return text(names.join('\n'));
};
