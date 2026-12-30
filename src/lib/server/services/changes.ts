import { and, eq, inArray, isNull, lte, min, sum } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import {
	accounts,
	assetPriceLinks,
	assetValuations,
	snapshots,
	trades,
	transactions
} from '#lib/db/schema.ts';
import { addDays } from '#lib/dates.ts';
import type { OutsideFlow, SeriesPoint } from '#lib/domain/networth.ts';
import { cashEffect } from '#lib/domain/portfolio.ts';
import { cents } from '#lib/money/index.ts';
import { firstPricedDays, quantityFlows } from './asset-prices.ts';
import { accountValues } from './networth.ts';
import { positionHistories } from './portfolio.ts';
import { ensureSnapshots, netWorthSeries } from './snapshots.ts';

/**
 * Value that was already there and is only new in the app: the opening value of accounts and
 * shares moved in from (or out to) a depot that is not in the app. Needs current snapshots.
 */
export function enteredFlows(db: Db, accountIds: readonly string[], today: string): OutsideFlow[] {
	const scope = [...accountIds];
	if (scope.length === 0) return [];
	const flows: OutsideFlow[] = [];
	const priced = firstPricedDays(db);
	const firstValuation = new Map(
		db
			.select({ id: assetValuations.accountId, date: min(assetValuations.date) })
			.from(assetValuations)
			.groupBy(assetValuations.accountId)
			.all()
			.map((row) => [row.id, row.date])
	);
	const opened = db
		.select({ id: accounts.id, date: accounts.openingDate, amount: accounts.openingBalanceCents })
		.from(accounts)
		.where(inArray(accounts.id, scope))
		.all();
	for (const account of opened) {
		const valued = firstValuation.get(account.id);
		if (!priced.has(account.id) && (!valued || valued > account.date)) {
			if (account.date <= today) flows.push({ date: account.date, amountCents: account.amount });
			continue;
		}
		// a price or a valuation sets the first value, not the opening value
		const first = valued && valued < account.date ? valued : account.date;
		const days = new Set([first]);
		// Gold older than its first known price: what it is worth on that day was there before. The
		// same goes for the first value entered by hand while there was none.
		const pricedDay = priced.get(account.id);
		if (pricedDay && pricedDay > first) days.add(pricedDay);
		if (priced.has(account.id) && account.amount === 0 && valued && valued > first)
			if (!pricedDay || valued < pricedDay) days.add(valued);
		const valueOn = (day: string) =>
			db
				.select({ valueCents: snapshots.valueCents })
				.from(snapshots)
				.where(and(eq(snapshots.accountId, account.id), eq(snapshots.date, day)))
				.get()?.valueCents ?? 0;
		// money booked to the account on that day or before it is not new: it comes from another
		// account, and the first value replaces it
		const paidOn = (day: string) =>
			db
				.select({ total: sum(transactions.amountCents).mapWith(Number) })
				.from(transactions)
				.where(
					and(
						isNull(transactions.deletedAt),
						eq(transactions.accountId, account.id),
						eq(transactions.date, day)
					)
				)
				.get()?.total ?? 0;
		for (const date of days) {
			if (date > today) continue;
			const amountCents = valueOn(date) - valueOn(addDays(date, -1)) - paidOn(date);
			flows.push({ date, amountCents });
		}
	}
	return [...flows, ...movedShares(db, scope, today, 'outside')];
}

/** Shares moved into or out of these depots at their market value of that day. */
function movedShares(
	db: Db,
	scope: readonly string[],
	today: string,
	which: 'outside' | 'between'
): OutsideFlow[] {
	// the histories take a moment: only needed when something was moved at all
	const moved = db
		.select({ id: trades.id })
		.from(trades)
		.where(
			and(
				isNull(trades.deletedAt),
				inArray(trades.type, ['transfer_in', 'transfer_out']),
				inArray(trades.accountId, [...scope]),
				lte(trades.date, today)
			)
		)
		.limit(1)
		.get();
	if (!moved) return [];
	return positionHistories(db, today)
		.filter((history) => scope.includes(history.accountId))
		.flatMap((history) => history.days)
		.map((day) => ({
			date: day.date,
			amountCents:
				which === 'outside'
					? day.outsideCents
					: day.transferInCents - day.transferOutCents - day.outsideCents
		}))
		.filter((flow) => flow.amountCents !== 0);
}

/**
 * Money that was moved into or out of these accounts without being income or a cost: transfers
 * and purchases or sales whose other side lies outside (another account, or none was given).
 * When both sides are inside, they cancel out.
 */
function movedFlows(db: Db, accountIds: readonly string[], today: string): OutsideFlow[] {
	const scope = [...accountIds];
	if (scope.length === 0) return [];
	const orders = db
		.select()
		.from(trades)
		.where(and(isNull(trades.deletedAt), lte(trades.date, today)))
		.all();
	// fees and taxes of a depot are booked like transfers, but they are costs
	const costs = new Set(
		orders
			.filter((trade) => trade.type === 'fee' || trade.type === 'tax')
			.map((trade) => trade.cashTransactionId)
	);
	const cash = db
		.select({ id: transactions.id, date: transactions.date, amountCents: transactions.amountCents })
		.from(transactions)
		.where(
			and(
				isNull(transactions.deletedAt),
				eq(transactions.type, 'transfer'),
				inArray(transactions.accountId, scope),
				lte(transactions.date, today)
			)
		)
		.all()
		.filter((booking) => !costs.has(booking.id));
	const shares = orders
		.filter(
			(trade) =>
				(trade.type === 'buy' || trade.type === 'sell') && accountIds.includes(trade.accountId)
		)
		.map((trade) => ({ date: trade.date, amountCents: -cashEffect(trade) }));
	const metals = db
		.select({ id: assetPriceLinks.accountId })
		.from(assetPriceLinks)
		.where(inArray(assetPriceLinks.accountId, scope))
		.all()
		.flatMap(({ id }) => quantityFlows(db, id, today).flows);
	return [
		...cash.map(({ date, amountCents }) => ({ date, amountCents })),
		...shares,
		...metals,
		...movedShares(db, scope, today, 'between')
	];
}

export interface NetWorthHistory {
	points: SeriesPoint[];
	/** Money and accounts that came from outside: part of the value, but no gain (per day). */
	outside: OutsideFlow[];
}

/** Net worth of every day up to today, and what of it was only added from outside. */
export function netWorthHistory(db: Db, today: string): NetWorthHistory {
	ensureSnapshots(db, today);
	const counted = db
		.select({ id: accounts.id })
		.from(accounts)
		.where(and(isNull(accounts.deletedAt), eq(accounts.includeInNetWorth, true)))
		.all()
		.map((account) => account.id);
	const values = accountValues(db, today);
	const byDate = new Map<string, number>();
	for (const flow of [...enteredFlows(db, counted, today), ...movedFlows(db, counted, today)])
		byDate.set(flow.date, (byDate.get(flow.date) ?? 0) + flow.amountCents);
	return {
		points: [
			...netWorthSeries(db).filter((point) => point.date < today),
			// today's point always shows the live value
			{
				date: today,
				valueCents: cents(counted.reduce((sum, id) => sum + (values.get(id) ?? 0), 0))
			}
		],
		outside: [...byDate.entries()]
			.filter(([, amount]) => amount !== 0)
			.map(([date, amount]) => ({ date, amountCents: cents(amount) }))
			.sort((a, b) => (a.date < b.date ? -1 : 1))
	};
}
