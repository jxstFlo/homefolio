import { and, asc, eq, isNull, lte, sql } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import {
	accounts,
	securities,
	securityAllocations,
	trades,
	type AllocationDimension
} from '#lib/db/schema.ts';
import { addDays, addMonthsToMonth, monthOf, monthRange } from '#lib/dates.ts';
import { rangeStart, type HistoryRange } from '#lib/domain/networth.ts';
import {
	allocation,
	periodCashFlows,
	realizedEvents,
	ttwrorBp,
	yearlyReturnBp,
	type DayPoint
} from '#lib/domain/performance.ts';
import { SECURITY_KIND_LABELS, splitsFirst } from '#lib/domain/portfolio.ts';
import { cents, type Cents } from '#lib/money/index.ts';
import { markSnapshotsDirty } from './dirty.ts';
import {
	inExistingAccount,
	listPositions,
	positionHistories,
	type PositionDay
} from './portfolio.ts';
import { geoName } from '#lib/domain/geo.ts';
import { t } from '#lib/i18n/insights/index.ts';

export interface PerformanceResult {
	/** Time-weighted return over the period (not annualized), basis points. */
	ttwrorBp: number | null;
	/** Money-weighted return per year (IZF), basis points; null for less than one year. */
	irrBp: number | null;
	startValueCents: Cents;
	endValueCents: Cents;
	/** Gain in euros over the period: end value + withdrawals − start value − deposits. */
	gainCents: Cents;
}

function measure(days: readonly PositionDay[], from: string | null): PerformanceResult {
	const inPeriod = from ? days.filter((day) => day.date >= from) : [...days];
	const before = from ? days.filter((day) => day.date < from).at(-1) : undefined;
	const startValue = before?.valueCents ?? 0;
	const points: DayPoint[] = inPeriod;
	const inflow = inPeriod.reduce((sum, day) => sum + day.inflowCents, 0);
	const outflow = inPeriod.reduce((sum, day) => sum + day.outflowCents, 0);
	const endValue = inPeriod.at(-1)?.valueCents ?? startValue;
	return {
		ttwrorBp: ttwrorBp(points, startValue),
		irrBp: yearlyReturnBp(
			periodCashFlows(points, startValue, from ? addDays(from, -1) : (inPeriod[0]?.date ?? ''))
		),
		startValueCents: cents(startValue),
		endValueCents: cents(endValue),
		gainCents: cents(endValue + outflow - startValue - inflow)
	};
}

/**
 * Adds up the days of several positions. Transfers between them are no money in or out: what
 * leaves one depot arrives in the other. Only a remainder counts as a flow, for example when the
 * other depot has been deleted.
 */
function sumDays(histories: readonly { days: PositionDay[] }[]): PositionDay[] {
	const byDate = new Map<string, PositionDay>();
	for (const history of histories) {
		for (const day of history.days) {
			const current = byDate.get(day.date);
			if (!current) byDate.set(day.date, { ...day });
			else {
				current.valueCents += day.valueCents;
				current.investedCents += day.investedCents;
				current.inflowCents += day.inflowCents;
				current.outflowCents += day.outflowCents;
				current.transferInCents += day.transferInCents;
				current.transferOutCents += day.transferOutCents;
				current.outsideCents += day.outsideCents;
			}
		}
	}
	return [...byDate.values()]
		.map((day) => {
			const internal = Math.min(day.transferInCents, day.transferOutCents);
			return {
				...day,
				inflowCents: day.inflowCents + day.transferInCents - internal,
				outflowCents: day.outflowCents + day.transferOutCents - internal,
				transferInCents: 0,
				transferOutCents: 0
			};
		})
		.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/**
 * Fees booked on a depot without a security (e.g. "Depotgebühr"): they belong to no position but
 * lower the result of the whole portfolio.
 */
function depotFees(db: Db, to: string): { days: PositionDay[] } {
	const fees = db
		.select({ date: trades.date, amountCents: trades.amountCents })
		.from(trades)
		.where(
			and(
				isNull(trades.deletedAt),
				isNull(trades.securityId),
				eq(trades.type, 'fee'),
				inExistingAccount,
				lte(trades.date, to)
			)
		)
		.all();
	return {
		days: fees.map((fee) => ({
			date: fee.date,
			valueCents: 0,
			investedCents: 0,
			inflowCents: 0,
			outflowCents: -fee.amountCents,
			transferInCents: 0,
			transferOutCents: 0,
			outsideCents: 0
		}))
	};
}

export interface DepotDay {
	date: string;
	valueCents: Cents;
	investedCents: Cents;
}

/** Value of all open positions and the money invested in them, for every day up to `today`. */
export function depotHistory(db: Db, today: string): DepotDay[] {
	return sumDays(positionHistories(db, today)).map((day) => ({
		date: day.date,
		valueCents: cents(day.valueCents),
		investedCents: cents(day.investedCents)
	}));
}

/** Performance of the whole portfolio and of every security for a period ending today. */
export function depotPerformance(db: Db, range: HistoryRange, today: string) {
	const from = rangeStart(range, today);
	const histories = positionHistories(db, today);
	const names = new Map(
		db
			.select({ id: securities.id, name: securities.name })
			.from(securities)
			.all()
			.map((s) => [s.id, s.name])
	);
	const bySecurity = new Map<string, { days: PositionDay[] }[]>();
	for (const history of histories) {
		bySecurity.set(history.securityId, [...(bySecurity.get(history.securityId) ?? []), history]);
	}
	return {
		total: measure(sumDays([...histories, depotFees(db, today)]), from),
		positions: [...bySecurity.entries()]
			.map(([securityId, list]) => ({
				securityId,
				name: names.get(securityId) ?? '?',
				...measure(sumDays(list), from)
			}))
			// positions that were neither held nor traded in the period say nothing
			.filter((p) => p.startValueCents !== 0 || p.endValueCents !== 0 || p.gainCents !== 0)
			.sort((a, b) => b.endValueCents - a.endValueCents || a.name.localeCompare(b.name, 'de'))
	};
}

/** Where the money is: by kind of security, by depot, and by region/sector where maintained. */
export function depotAllocation(db: Db) {
	const positions = listPositions(db).filter((p) => p.quantity > 0n);
	const depotNames = new Map(
		db
			.select({ id: accounts.id, name: accounts.name })
			.from(accounts)
			.all()
			.map((a) => [a.id, a.name])
	);
	const weights = db.select().from(securityAllocations).all();
	const byDimension = (dimension: AllocationDimension) => {
		if (!weights.some((w) => w.dimension === dimension)) return [];
		return allocation(
			positions.flatMap((position) => {
				const own = weights.filter(
					(w) => w.securityId === position.securityId && w.dimension === dimension
				);
				if (own.length === 0) return [{ name: t.unassigned, valueCents: position.valueCents }];
				return own.map((w) => ({
					name: geoName(w.key),
					valueCents: Math.round((position.valueCents * w.weightBp) / 10_000)
				}));
			})
		);
	};
	return {
		kind: allocation(
			positions.map((p) => ({ name: SECURITY_KIND_LABELS[p.kind], valueCents: p.valueCents }))
		),
		depot: allocation(
			positions.map((p) => ({ name: depotNames.get(p.accountId) ?? '?', valueCents: p.valueCents }))
		),
		region: byDimension('region'),
		sector: byDimension('sector')
	};
}

/** Dividends per month (last 12 months) and dividends, taxes and realized gains per year. */
export function depotIncome(db: Db, today: string) {
	const entered = db
		.select()
		.from(trades)
		.where(and(isNull(trades.deletedAt), inExistingAccount, lte(trades.date, today)))
		.orderBy(asc(trades.date), asc(trades.createdAt), asc(trades.id))
		.all();
	const all = splitsFirst(entered);
	const groups = new Map<string, typeof all>();
	for (const trade of all) {
		const key = `${trade.accountId}|${trade.securityId}`;
		groups.set(key, [...(groups.get(key) ?? []), trade]);
	}
	const events = [...groups.values()].flatMap((group) => realizedEvents(group));

	const months = monthRange(addMonthsToMonth(monthOf(today), -11), monthOf(today)).map((month) => ({
		month,
		totalCents: cents(
			events.filter((e) => monthOf(e.date) === month).reduce((sum, e) => sum + e.dividendCents, 0)
		)
	}));
	const years = [...new Set(events.map((e) => e.date.slice(0, 4)))]
		.sort()
		.reverse()
		.map((year) => {
			const own = events.filter((e) => e.date.startsWith(year));
			return {
				year,
				dividendsCents: cents(own.reduce((sum, e) => sum + e.dividendCents, 0)),
				realizedCents: cents(own.reduce((sum, e) => sum + e.realizedCents, 0)),
				taxesCents: cents(own.reduce((sum, e) => sum + e.taxesCents, 0))
			};
		});
	return { months, years };
}

export function getWeights(db: Db, securityId: string, dimension: AllocationDimension) {
	return db
		.select()
		.from(securityAllocations)
		.where(
			and(
				eq(securityAllocations.securityId, securityId),
				eq(securityAllocations.dimension, dimension)
			)
		)
		.orderBy(sql`${securityAllocations.weightBp} desc`)
		.all();
}

/** Replaces the regions or sectors of a security (weights must add up to 100 %, or be empty). */
export function setWeights(
	db: Db,
	securityId: string,
	dimension: AllocationDimension,
	weights: readonly { key: string; weightBp: number }[]
): void {
	db.transaction((tx) => {
		tx.delete(securityAllocations)
			.where(
				and(
					eq(securityAllocations.securityId, securityId),
					eq(securityAllocations.dimension, dimension)
				)
			)
			.run();
		for (const weight of weights) {
			tx.insert(securityAllocations)
				.values({ securityId, dimension, ...weight })
				.run();
		}
	});
	markSnapshotsDirty();
}
