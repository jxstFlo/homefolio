import { addDays } from '../dates.ts';
import { cents, type Cents } from '../money/index.ts';

export interface HistoryAccount {
	id: string;
	openingDate: string;
	openingBalanceCents: Cents;
}

export interface HistoryBooking {
	accountId: string;
	date: string;
	amountCents: Cents;
}

export interface DailyValue {
	date: string;
	accountId: string;
	valueCents: Cents;
}

export interface HistoryValuation {
	accountId: string;
	date: string;
	valueCents: Cents;
}

/**
 * Balance of every account at the end of every day up to `to`. An account's history starts
 * on its opening date (or its first booking or valuation, if that is earlier).
 * A valuation (assets, loans) sets the value at the end of its day; bookings on later days
 * continue from there – e.g. loan repayments after the last entered remaining debt. In the same
 * way the opening value replaces older valuations on the opening date.
 */
export function dailyBalances(
	accounts: readonly HistoryAccount[],
	bookings: readonly HistoryBooking[],
	to: string,
	valuations: readonly HistoryValuation[] = []
): DailyValue[] {
	const result: DailyValue[] = [];
	const byDate = <T extends { date: string }>(a: T, b: T) =>
		a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
	for (const account of accounts) {
		const own = bookings.filter((booking) => booking.accountId === account.id).sort(byDate);
		const resets = valuations
			.filter((valuation) => valuation.accountId === account.id)
			.sort(byDate);
		let start = account.openingDate;
		if (own.length > 0 && own[0].date < start) start = own[0].date;
		if (resets.length > 0 && resets[0].date < start) start = resets[0].date;
		let balance = 0;
		let index = 0;
		let resetIndex = 0;
		for (let date = start; date <= to; date = addDays(date, 1)) {
			if (date === account.openingDate)
				balance = (resetIndex > 0 ? 0 : balance) + account.openingBalanceCents;
			while (index < own.length && own[index].date === date) balance += own[index++].amountCents;
			while (resetIndex < resets.length && resets[resetIndex].date === date)
				balance = resets[resetIndex++].valueCents;
			result.push({ date, accountId: account.id, valueCents: cents(balance) });
		}
	}
	return result;
}

export interface SeriesPoint {
	date: string;
	valueCents: Cents;
}

/** Value on `date`: the last known point on or before it; null before the series starts. */
export function valueAt(series: readonly SeriesPoint[], date: string): Cents | null {
	let found: Cents | null = null;
	for (const point of series) {
		if (point.date > date) break;
		found = point.valueCents;
	}
	return found;
}

/**
 * Comparison value for "change since …": the value on that day, or – when the records only
 * begin later (app started during the year) – the first recorded value.
 */
export function baselineAt(series: readonly SeriesPoint[], date: string): Cents | null {
	return valueAt(series, date) ?? series[0]?.valueCents ?? null;
}

export const HISTORY_RANGES = ['1M', '6M', 'YTD', '1J', 'Max'] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];

/** First day shown for a range that ends today. */
export function rangeStart(range: HistoryRange, today: string): string | null {
	switch (range) {
		case '1M':
			return addDays(today, -30);
		case '6M':
			return addDays(today, -182);
		case '1J':
			return addDays(today, -365);
		case 'YTD':
			return `${today.slice(0, 4)}-01-01`;
		case 'Max':
			return null;
	}
}

/** The part of a daily history that lies in a range ending today. */
export function inRange<T extends { date: string }>(
	points: readonly T[],
	range: HistoryRange,
	today: string
): T[] {
	const start = rangeStart(range, today);
	return start === null ? [...points] : points.filter((point) => point.date >= start);
}

/** Value that came from outside on a day (negative: went there): part of the value, no gain. */
export interface OutsideFlow {
	date: string;
	amountCents: number;
}

/** Sum of what came from outside after `after` up to `to`. */
export function outsideBetween(flows: readonly OutsideFlow[], after: string, to: string): Cents {
	return cents(
		flows.reduce(
			(sum, flow) => (flow.date > after && flow.date <= to ? sum + flow.amountCents : sum),
			0
		)
	);
}

export interface RangeChange {
	/** Change by income, costs and price movements, without what came from outside. */
	changeCents: Cents;
	/** New accounts, deposits and purchases from outside; part of the value, not of the change. */
	outsideCents: Cents;
	/** Set when the records begin inside the range: the change counts from this day. */
	since: string | null;
}

/**
 * Change of the value over a range that ends today, for the line below the big number.
 * YTD compares with 31 December; null while there is nothing to compare with.
 * What was only paid in or newly entered (`outside`) is no gain and does not count.
 */
export function rangeChange(
	series: readonly SeriesPoint[],
	range: HistoryRange,
	today: string,
	outside: readonly OutsideFlow[] = []
): RangeChange | null {
	if (series.length < 2) return null;
	const start = rangeStart(range, today);
	const from = start === null ? null : range === 'YTD' ? addDays(start, -1) : start;
	const base = from === null ? series[0].valueCents : baselineAt(series, from);
	if (base === null) return null;
	const since = from !== null && from > series[0].date ? from : series[0].date;
	const outsideCents = outsideBetween(outside, since, today);
	return {
		changeCents: cents(series[series.length - 1].valueCents - base - outsideCents),
		outsideCents,
		since: from !== null && series[0].date > from ? series[0].date : null
	};
}
