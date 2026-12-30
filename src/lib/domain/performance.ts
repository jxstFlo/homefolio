import { diffDays } from '../dates.ts';
import type { Cents } from '../money/index.ts';
import { applyTrade, EMPTY_POSITION, type PositionTrade } from './portfolio.ts';
import { t } from '#lib/i18n/insights/index.ts';

// Returns are ratios, not money: they are calculated with floating point numbers and
// reported as integer basis points. All money amounts stay integer cents.

export interface CashFlow {
	date: string;
	/** From the investor's view: money paid in is negative, money received is positive. */
	amountCents: number;
}

function presentValue(flows: readonly CashFlow[], rate: number, start: string): number {
	return flows.reduce(
		(sum, flow) => sum + flow.amountCents / Math.pow(1 + rate, diffDays(start, flow.date) / 365),
		0
	);
}

/**
 * Internal rate of return (IZF, money-weighted, per year) in basis points: the yearly interest
 * rate at which all payments and the final value balance out. Null when it cannot be
 * determined (no investment, no return, or less than a day).
 */
export function irrBp(flows: readonly CashFlow[]): number | null {
	const relevant = flows.filter((flow) => flow.amountCents !== 0);
	if (!relevant.some((f) => f.amountCents < 0) || !relevant.some((f) => f.amountCents > 0))
		return null;
	const sorted = [...relevant].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
	const start = sorted[0].date;
	if (diffDays(start, sorted[sorted.length - 1].date) < 1) return null;

	// The present value falls as the rate rises (for an investment); bisect between −99,99 % and +1 000 000 %.
	let low = -0.9999;
	let high = 10_000;
	const atLow = presentValue(sorted, low, start);
	const atHigh = presentValue(sorted, high, start);
	if (atLow === 0) return Math.round(low * 10_000);
	if (atLow > 0 === atHigh > 0) return null;
	for (let i = 0; i < 200; i++) {
		const mid = (low + high) / 2;
		const value = presentValue(sorted, mid, start);
		if (value > 0 === atLow > 0) low = mid;
		else high = mid;
		if (high - low < 1e-9) break;
	}
	return Math.round(((low + high) / 2) * 10_000);
}

export interface DayPoint {
	date: string;
	/** Market value at the end of the day. */
	valueCents: number;
	/** Money paid in on that day (purchases incl. fees). */
	inflowCents: number;
	/** Money taken out on that day (sale proceeds, dividends; fees and taxes paid separately are negative). */
	outflowCents: number;
}

/**
 * Less than one euro is a leftover of a sale (e.g. 0,0001 coins): rounded to whole cents its
 * daily returns are noise that would drown the return of the real holding.
 */
const MIN_BASE_CENTS = 100;

/**
 * True time-weighted rate of return (TTWROR) in basis points: the product of the daily
 * returns, so that the timing and size of deposits and withdrawals do not matter.
 * Daily return = (end value + withdrawals) / (previous value + deposits).
 * Days with less than one euro at work are left out.
 * `startValueCents` is the value at the end of the day before the first point.
 */
export function ttwrorBp(points: readonly DayPoint[], startValueCents = 0): number | null {
	let factor = 1;
	let previous = startValueCents;
	let measured = false;
	for (const point of points) {
		const base = previous + point.inflowCents;
		if (base >= MIN_BASE_CENTS) {
			factor *= (point.valueCents + point.outflowCents) / base;
			measured = true;
		}
		previous = point.valueCents;
	}
	return measured ? Math.round((factor - 1) * 10_000) : null;
}

/** Days from which a yearly return says something: before that it would only be extrapolated. */
export const MIN_IRR_DAYS = 365;

/** IZF of a period, or null when there is less than one year between first and last payment. */
export function yearlyReturnBp(flows: readonly CashFlow[]): number | null {
	const dates = flows
		.filter((flow) => flow.amountCents !== 0)
		.map((flow) => flow.date)
		.sort();
	if (dates.length === 0 || diffDays(dates[0], dates[dates.length - 1]) < MIN_IRR_DAYS) return null;
	return irrBp(flows);
}

/** Cash flows of a period for the IRR: start value in, flows in between, end value out. */
export function periodCashFlows(
	points: readonly DayPoint[],
	startValueCents: number,
	startDate: string
): CashFlow[] {
	const flows: CashFlow[] = [];
	if (startValueCents > 0) flows.push({ date: startDate, amountCents: -startValueCents });
	for (const point of points) {
		if (point.inflowCents !== 0) flows.push({ date: point.date, amountCents: -point.inflowCents });
		if (point.outflowCents !== 0) flows.push({ date: point.date, amountCents: point.outflowCents });
	}
	const last = points[points.length - 1];
	if (last && last.valueCents > 0) flows.push({ date: last.date, amountCents: last.valueCents });
	return flows;
}

export interface DatedTrade extends PositionTrade {
	date: string;
}

export interface RealizedEvent {
	date: string;
	realizedCents: Cents;
	dividendCents: Cents;
	taxesCents: Cents;
}

/**
 * Realized gains, dividends and taxes per transaction date (trades of one position, in
 * chronological order) – the basis for "per year" and "per month" tables.
 */
export function realizedEvents(trades: readonly DatedTrade[]): RealizedEvent[] {
	const events: RealizedEvent[] = [];
	let position = EMPTY_POSITION;
	for (const trade of trades) {
		const next = applyTrade(position, trade);
		const realized = next.realizedCents - position.realizedCents;
		const dividend = next.dividendsCents - position.dividendsCents;
		const taxes = next.taxesCents - position.taxesCents;
		if (realized !== 0 || dividend !== 0 || taxes !== 0) {
			events.push({
				date: trade.date,
				realizedCents: realized as Cents,
				dividendCents: dividend as Cents,
				taxesCents: taxes as Cents
			});
		}
		position = next;
	}
	return events;
}

export interface AllocationSlice {
	name: string;
	valueCents: Cents;
	shareBp: number;
}

/** Sums values by name and adds each slice's share of the total, largest first. */
export function allocation(
	items: readonly { name: string; valueCents: number }[]
): AllocationSlice[] {
	const sums = new Map<string, number>();
	for (const item of items) {
		if (item.valueCents > 0) sums.set(item.name, (sums.get(item.name) ?? 0) + item.valueCents);
	}
	const total = [...sums.values()].reduce((sum, value) => sum + value, 0);
	return [...sums.entries()]
		.map(([name, value]) => ({
			name,
			valueCents: value as Cents,
			shareBp: total > 0 ? Math.round((value * 10_000) / total) : 0
		}))
		.sort((a, b) => b.valueCents - a.valueCents || a.name.localeCompare(b.name, 'de'));
}

/**
 * Parses "USA 60, Europa 25, Asien 15" into weights in basis points.
 * Returns an error message when the shares do not add up to 100 %.
 */
export function parseWeights(
	text: string
): { weights: { key: string; weightBp: number }[] } | { error: string } {
	const parts = text
		// a comma separates entries unless it is a decimal comma ("25,5")
		.split(/[;\n]|,(?=\s*\D)/)
		.map((part) => part.trim())
		.filter(Boolean);
	const weights: { key: string; weightBp: number }[] = [];
	for (const part of parts) {
		const match = /^(.+?)\s+(\d{1,3})(?:[.,](\d{1,2}))?\s*%?$/.exec(part);
		if (!match) return { error: t.notUnderstood(part) };
		const weightBp = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
		const key = match[1].trim();
		if (weights.some((w) => w.key.toLowerCase() === key.toLowerCase()))
			return { error: t.twice(key) };
		if (weightBp > 0) weights.push({ key, weightBp });
	}
	const sum = weights.reduce((total, weight) => total + weight.weightBp, 0);
	if (weights.length > 0 && sum !== 10_000) {
		return { error: t.notHundred };
	}
	return { weights };
}
