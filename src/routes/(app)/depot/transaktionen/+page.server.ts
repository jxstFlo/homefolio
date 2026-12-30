import { getDb } from '#lib/server/db.ts';
import { listTrades } from '#lib/server/services/portfolio.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	return { trades: listTrades(getDb()), ok: url.searchParams.has('ok') };
};
