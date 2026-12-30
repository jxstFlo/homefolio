import { toIsoDate } from '#lib/dates.ts';
import { cents } from '#lib/money/index.ts';
import { getDb } from '#lib/server/db.ts';
import { cashBalances, listAccounts } from '#lib/server/services/accounts.ts';
import { depotHistory } from '#lib/server/services/analysis.ts';
import {
	depotTotals,
	HOLDING_TYPES,
	listPositions,
	listSecurities
} from '#lib/server/services/portfolio.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const today = toIsoDate();
	const depots = listAccounts(db, { includeArchived: true }).filter((a) =>
		HOLDING_TYPES.includes(a.type)
	);
	const names = new Map(depots.map((depot) => [depot.id, depot.name]));
	const positions = listPositions(db);
	const totals = depotTotals(db);
	const cash = cashBalances(db);
	const from = url.searchParams.get('konto') ?? '';
	return {
		today,
		/** Opened from this account: "back" leads there again. */
		from: names.has(from) ? { id: from, name: names.get(from)! } : null,
		hasDepots: depots.length > 0,
		hasSecurities: listSecurities(db).length > 0,
		totals,
		// Today's point always shows the live value.
		history: depotHistory(db, today).map((day) =>
			day.date === today
				? { date: today, valueCents: totals.valueCents, investedCents: totals.investedCents }
				: day
		),
		realizedCents: cents(positions.reduce((sum, p) => sum + p.realizedCents, 0)),
		dividendsCents: cents(positions.reduce((sum, p) => sum + p.dividendsCents, 0)),
		positions: positions
			.filter((p) => p.quantity > 0n && names.has(p.accountId))
			.map((p) => ({
				key: `${p.accountId}|${p.securityId}`,
				securityId: p.securityId,
				name: p.securityName,
				depotName: names.get(p.accountId)!,
				hasPrice: p.price !== null,
				valueCents: p.valueCents,
				gainBp: p.gainBp
			})),
		/** Depots with money on their settlement account. */
		cash: depots
			.map((depot) => ({
				id: depot.id,
				name: depot.name,
				cashCents: cash.get(depot.id) ?? cents(0)
			}))
			.filter((depot) => depot.cashCents !== 0)
	};
};
