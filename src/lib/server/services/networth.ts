import type { Db } from '#lib/db/client.ts';
import { cents, type Cents } from '#lib/money/index.ts';
import { cashBalances, listAccounts } from './accounts.ts';
import { toIsoDate } from '#lib/dates.ts';
import { linkedValues } from './asset-prices.ts';
import { depotValues, listPositions } from './portfolio.ts';

/**
 * Value of every account at the end of `today`. For normal accounts this is the balance;
 * for a depot it is the settlement balance plus the value of its positions; for an asset that
 * is linked to a price it is quantity × price (a manual valuation of today wins).
 */
export function accountValues(db: Db, today: string = toIsoDate()): Map<string, Cents> {
	const values = cashBalances(db, today);
	for (const [accountId, depot] of depotValues(db, today)) {
		values.set(accountId, cents((values.get(accountId) ?? 0) + depot.valueCents));
	}
	for (const [accountId, linked] of linkedValues(db, today))
		values.set(accountId, linked.valueCents);
	return values;
}

export interface NetWorthBreakdown {
	cashCents: Cents;
	depotCents: Cents;
	/** Crypto as its own asset class: crypto wallets plus coins held in a depot. */
	cryptoCents: Cents;
	assetCents: Cents;
	loanCents: Cents;
	netWorthCents: Cents;
}

const CASH_TYPES = ['checking', 'savings', 'fixed_deposit', 'credit_card', 'cash'];

/** Net worth by asset class; only accounts that count towards the net worth. */
export function netWorthBreakdown(
	db: Db,
	today: string = toIsoDate(),
	values: Map<string, Cents> = accountValues(db, today)
): NetWorthBreakdown {
	const counted = listAccounts(db, { includeArchived: true }).filter((a) => a.includeInNetWorth);
	const sum = (types: string[]) =>
		counted
			.filter((a) => types.includes(a.type))
			.reduce((total, a) => total + (values.get(a.id) ?? 0), 0);
	const depotIds = new Set(counted.filter((a) => a.type === 'brokerage').map((a) => a.id));
	const coinsInDepots = listPositions(db, today)
		.filter((p) => p.kind === 'crypto' && depotIds.has(p.accountId))
		.reduce((total, p) => total + p.valueCents, 0);
	const cash = sum(CASH_TYPES);
	const depots = sum(['brokerage']) - coinsInDepots;
	const crypto = sum(['crypto_wallet']) + coinsInDepots;
	const assets = sum(['asset']);
	const loans = sum(['loan']);
	return {
		cashCents: cents(cash),
		depotCents: cents(depots),
		cryptoCents: cents(crypto),
		assetCents: cents(assets),
		loanCents: cents(loans),
		netWorthCents: cents(cash + depots + crypto + assets + loans)
	};
}
