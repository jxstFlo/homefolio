import { ACCOUNT_TYPE_LABELS, groupByBank } from '#lib/domain/accounts.ts';
import { cents } from '#lib/money/index.ts';
import { getDb } from '#lib/server/db.ts';
import { listAccounts, listBanks, noBankPosition } from '#lib/server/services/accounts.ts';
import { accountValues } from '#lib/server/services/networth.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const showArchived = url.searchParams.has('archiv');
	const values = accountValues(db);
	const all = listAccounts(db, { includeArchived: true });
	const visible = all
		.filter((account) => showArchived || !account.archivedAt)
		.map((account) => ({
			id: account.id,
			bankId: account.bankId,
			name: account.name,
			type: account.type,
			typeLabel: ACCOUNT_TYPE_LABELS[account.type],
			archived: account.archivedAt !== null,
			includeInNetWorth: account.includeInNetWorth,
			valueCents: values.get(account.id) ?? cents(0)
		}));
	const banks = listBanks(db).map((bank) => ({
		id: bank.id,
		name: bank.name,
		short: bank.short,
		color: bank.color
	}));
	// The net worth always counts archived accounts too – they still hold money.
	const netWorth = groupByBank(
		banks,
		all.map((account) => ({
			id: account.id,
			bankId: account.bankId,
			includeInNetWorth: account.includeInNetWorth,
			valueCents: values.get(account.id) ?? cents(0)
		}))
	).netWorthCents;
	return {
		...groupByBank(banks, visible, noBankPosition(db)),
		netWorthCents: netWorth,
		showArchived,
		archivedCount: all.filter((account) => account.archivedAt).length,
		ok: url.searchParams.get('ok')
	};
};
