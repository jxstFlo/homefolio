import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { accounts, assetValuations, snapshots, transactions } from '#lib/db/schema.ts';
import { dailyBalances, type DailyValue, type SeriesPoint } from '#lib/domain/networth.ts';
import { cents, type Cents } from '#lib/money/index.ts';
import { linkedDailyRows } from './asset-prices.ts';
import { areSnapshotsDirty, markSnapshotsClean } from './dirty.ts';

export interface SnapshotRow extends DailyValue {
	investedCents: Cents | null;
}

/** Extra daily values that are added on top of the cash balance (depot positions). */
export type ExtraValues = (db: Db, to: string) => SnapshotRow[];

const extraSources: ExtraValues[] = [];

export function registerSnapshotSource(source: ExtraValues): void {
	if (!extraSources.includes(source)) extraSources.push(source);
}

/**
 * Rebuilds the daily value of every account from its bookings (and positions).
 * The whole history is recalculated, so later corrections of old bookings are reflected.
 */
export function rebuildSnapshots(db: Db, today: string): number {
	const allAccounts = db.select().from(accounts).where(isNull(accounts.deletedAt)).all();
	const bookings = db
		.select({
			accountId: transactions.accountId,
			date: transactions.date,
			amountCents: transactions.amountCents
		})
		.from(transactions)
		.where(isNull(transactions.deletedAt))
		.all();

	const rows = new Map<string, SnapshotRow>();
	const valuations = db.select().from(assetValuations).all();
	for (const value of dailyBalances(allAccounts, bookings, today, valuations)) {
		rows.set(`${value.date}|${value.accountId}`, { ...value, investedCents: null });
	}
	// Price-linked assets: their value per day comes from the price, not from bookings.
	for (const linked of linkedDailyRows(db, today)) {
		rows.set(`${linked.date}|${linked.accountId}`, { ...linked, investedCents: null });
	}
	for (const source of extraSources) {
		for (const extra of source(db, today)) {
			const key = `${extra.date}|${extra.accountId}`;
			const existing = rows.get(key);
			rows.set(key, {
				date: extra.date,
				accountId: extra.accountId,
				valueCents: cents((existing?.valueCents ?? 0) + extra.valueCents),
				investedCents: extra.investedCents
			});
		}
	}

	const insert = db.$client.prepare(
		'INSERT INTO snapshots (date, account_id, value_cents, invested_cents) VALUES (?, ?, ?, ?)'
	);
	db.$client.transaction(() => {
		db.$client.prepare('DELETE FROM snapshots').run();
		for (const row of rows.values()) {
			insert.run(row.date, row.accountId, row.valueCents, row.investedCents);
		}
	})();
	markSnapshotsClean();
	return rows.size;
}

/** Makes sure the history is current: rebuilt after changes and at least once per day. */
export function ensureSnapshots(db: Db, today: string): void {
	const latest = db
		.select({ date: sql<string | null>`max(${snapshots.date})` })
		.from(snapshots)
		.get();
	if (areSnapshotsDirty() || !latest?.date || latest.date < today) rebuildSnapshots(db, today);
}

/** Daily values of one account up to today; today always shows the live value. */
export function accountSeries(
	db: Db,
	accountId: string,
	today: string,
	valueCents: Cents
): SeriesPoint[] {
	ensureSnapshots(db, today);
	return [
		...netWorthSeries(db, [accountId]).filter((point) => point.date < today),
		{ date: today, valueCents }
	];
}

/** Value per day: the net worth (all accounts that count towards it) or the sum of the given accounts. */
export function netWorthSeries(db: Db, accountIds?: readonly string[]): SeriesPoint[] {
	if (accountIds && accountIds.length === 0) return [];
	return db
		.select({ date: snapshots.date, valueCents: sql<number>`sum(${snapshots.valueCents})` })
		.from(snapshots)
		.innerJoin(accounts, eq(accounts.id, snapshots.accountId))
		.where(
			and(
				isNull(accounts.deletedAt),
				// a goal can be linked to specific accounts; otherwise everything that counts
				accountIds
					? inArray(snapshots.accountId, [...accountIds])
					: eq(accounts.includeInNetWorth, true)
			)
		)
		.groupBy(snapshots.date)
		.orderBy(asc(snapshots.date))
		.all()
		.map((row) => ({ date: row.date, valueCents: cents(row.valueCents) }));
}
