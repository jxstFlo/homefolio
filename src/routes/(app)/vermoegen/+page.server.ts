import { toIsoDate } from '#lib/dates.ts';
import { cents } from '#lib/money/index.ts';
import { getDb } from '#lib/server/db.ts';
import { listAccounts } from '#lib/server/services/accounts.ts';
import { goalOverview } from '#lib/server/services/goals.ts';
import { accountValues, netWorthBreakdown } from '#lib/server/services/networth.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const values = accountValues(db);
	const accounts = listAccounts(db, { includeArchived: true }).map((account) => ({
		id: account.id,
		name: account.name,
		type: account.type,
		counts: account.includeInNetWorth,
		valueCents: values.get(account.id) ?? cents(0)
	}));
	return {
		ok: url.searchParams.has('ok'),
		breakdown: netWorthBreakdown(db, toIsoDate(), values),
		assets: accounts.filter((a) => a.type === 'asset'),
		loans: accounts.filter((a) => a.type === 'loan'),
		goals: goalOverview(db, toIsoDate())
	};
};
