import {
	addDays,
	addMonths,
	addMonthsToMonth,
	daysInMonth,
	firstDayOfMonth,
	formatDate,
	monthOf
} from '../dates.ts';
import { cents, divRound, formatPercentBp, type Cents } from '../money/index.ts';
import { t } from '#lib/i18n/interest/index.ts';

export type InterestType = 'savings' | 'fixed_deposit';

export function earnsInterest(type: string): type is InterestType {
	return type === 'savings' || type === 'fixed_deposit';
}

/** What decides when an account gets its interest. */
export interface InterestAccount {
	type: InterestType;
	openingDate: string;
	/** Festgeld: the day the money is free again; null = open end. */
	maturityDate: string | null;
}

/**
 * An interest rate and when it applies. Without an end it is the normal rate from `validFrom`
 * until the next normal one. With an end it is a promotional rate: it wins from `validFrom` to
 * `validUntil` (both inclusive), then the normal rate applies again.
 */
export interface RateEntry {
	validFrom: string;
	validUntil: string | null;
	rateBp: number;
}

/** The rate of a day in basis points; null = no rate was entered for this day. */
export function rateOn(rates: readonly RateEntry[], date: string): number | null {
	let normal: RateEntry | null = null;
	for (const rate of rates) {
		if (rate.validFrom > date) continue;
		if (rate.validUntil === null) {
			if (!normal || rate.validFrom > normal.validFrom) normal = rate;
		} else if (date <= rate.validUntil) return rate.rateBp;
	}
	return normal?.rateBp ?? null;
}

/** Days on which the rate may change, in order. */
function changeDates(rates: readonly RateEntry[]): string[] {
	const dates = rates.flatMap((rate) =>
		rate.validUntil === null ? [rate.validFrom] : [rate.validFrom, addDays(rate.validUntil, 1)]
	);
	return [...new Set(dates)].sort();
}

/** The next day after `date` on which another rate applies (0 = no interest from then on). */
export function nextRateChange(
	rates: readonly RateEntry[],
	date: string
): { date: string; rateBp: number } | null {
	const current = rateOn(rates, date) ?? 0;
	for (const day of changeDates(rates)) {
		const rateBp = rateOn(rates, day) ?? 0;
		if (day > date && rateBp !== current) return { date: day, rateBp };
	}
	return null;
}

/** Checks a rate against the other rates of the account (German messages per form field). */
export function rateErrors(
	entry: RateEntry,
	others: readonly RateEntry[]
): { validFrom?: string; validUntil?: string } {
	const until = entry.validUntil;
	if (until === null) {
		return others.some((rate) => rate.validUntil === null && rate.validFrom === entry.validFrom)
			? { validFrom: t.dayTaken }
			: {};
	}
	if (until < entry.validFrom) return { validUntil: t.endBeforeStart };
	const overlap = others.find(
		(rate) =>
			rate.validUntil !== null && rate.validFrom <= until && entry.validFrom <= rate.validUntil
	);
	return overlap
		? {
				validFrom: t.overlaps(formatDate(overlap.validFrom), formatDate(overlap.validUntil!))
			}
		: {};
}

// ---------------------------------------------------------------------------
// Interest of a period
// ---------------------------------------------------------------------------

export interface InterestSegment {
	/** First and last day (inclusive) with the same rate. */
	from: string;
	to: string;
	days: number;
	rateBp: number;
	cents: Cents;
}

export interface PeriodInterest {
	totalCents: Cents;
	segments: InterestSegment[];
}

const daysInYear = (date: string) =>
	daysInMonth(Number(date.slice(0, 4)), 2) === 29 ? 366n : 365n;
/** Common denominator of 365 and 366, so every day is an exact integer. */
const YEAR_PRODUCT = 365n * 366n;
const DENOMINATOR = 10_000n * YEAR_PRODUCT;

/**
 * Interest from the end-of-day balances (one entry per day, in order), "act/act" like most
 * German savings accounts: every day earns balance × rate of that day / 365 (366 in a leap
 * year). Negative balances earn nothing. Only the total is rounded to cents; the segments
 * (days with the same rate) are shares of it and always add up.
 * Example: 10.000 € at 3,65 % earn exactly 1,00 € per day.
 */
export function interestForDays(
	days: readonly { date: string; valueCents: Cents }[],
	rates: readonly RateEntry[]
): PeriodInterest {
	const parts: { from: string; to: string; days: number; rateBp: number; exact: bigint }[] = [];
	for (const { date, valueCents } of days) {
		const rateBp = rateOn(rates, date);
		if (rateBp === null) continue;
		const exact =
			valueCents > 0 ? BigInt(valueCents) * BigInt(rateBp) * (YEAR_PRODUCT / daysInYear(date)) : 0n;
		const last = parts.at(-1);
		if (last && last.rateBp === rateBp) {
			last.to = date;
			last.days++;
			last.exact += exact;
		} else parts.push({ from: date, to: date, days: 1, rateBp, exact });
	}
	const total = divRound(
		parts.reduce((sum, part) => sum + part.exact, 0n),
		DENOMINATOR
	);

	// largest remainder: the missing cents go to the parts that were cut off the most
	const shares = parts.map((part) => part.exact / DENOMINATOR);
	const missing = Number(total - shares.reduce((sum, share) => sum + share, 0n));
	const byRemainder = parts
		.map((part, index) => ({ index, rest: part.exact % DENOMINATOR }))
		.sort((a, b) => (a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1));
	for (const { index } of byRemainder.slice(0, missing)) shares[index]++;

	return {
		totalCents: cents(Number(total)),
		segments: parts.map(({ from, to, days, rateBp }, index) => ({
			from,
			to,
			days,
			rateBp,
			cents: cents(Number(shares[index]))
		}))
	};
}

/** `2,50 % bis 14.12.2026, dann 2,00 %` – note of a payout with several rates; else null. */
export function segmentsNote(segments: readonly InterestSegment[]): string | null {
	if (segments.length < 2) return null;
	return segments
		.map((segment, index) =>
			index === segments.length - 1
				? formatPercentBp(segment.rateBp)
				: t.rateUntil(formatPercentBp(segment.rateBp), formatDate(segment.to))
		)
		.join(t.then);
}

// ---------------------------------------------------------------------------
// Payout periods
// ---------------------------------------------------------------------------

/** End of the term; only a Festgeld has one. */
const endOf = (account: InterestAccount) =>
	account.type === 'fixed_deposit' ? account.maturityDate : null;

/**
 * When the interest that accrues from `from` on is paid out:
 * - Tagesgeld: on the first day of the following month (for the month that just ended),
 * - Festgeld: on the next anniversary of the opening date, for the last time on the end date.
 * The payout covers all days from `from` up to the day before. Null = nothing accrues any more.
 */
export function interestDueDate(account: InterestAccount, from: string): string | null {
	if (account.type === 'savings') return firstDayOfMonth(addMonthsToMonth(monthOf(from), 1));
	const end = endOf(account);
	if (end !== null && from >= end) return null;
	let due = addMonths(account.openingDate, 12);
	for (let years = 2; due <= from; years++) due = addMonths(account.openingDate, 12 * years);
	return end !== null && end < due ? end : due;
}

/** First day of the payout period that contains `date`. */
export function periodStart(account: InterestAccount, date: string): string {
	if (account.type === 'savings') return firstDayOfMonth(monthOf(date));
	const end = endOf(account);
	if (end !== null && date >= end) return end;
	let start = account.openingDate;
	for (let years = 1; ; years++) {
		const next = addMonths(account.openingDate, 12 * years);
		if (next > date) return start;
		start = next;
	}
}

/** Date of the next payout with interest in it; null when no rate above 0 % is coming. */
export function nextInterestDue(
	account: InterestAccount,
	interestFrom: string,
	rates: readonly RateEntry[]
): string | null {
	const first = [interestFrom, ...changeDates(rates).filter((date) => date > interestFrom)].find(
		(date) => (rateOn(rates, date) ?? 0) > 0
	);
	return first ? interestDueDate(account, first) : null;
}
