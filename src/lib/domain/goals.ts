import { addDays, addMonths, diffDays } from '../dates.ts';
import { cents, divRound, ratioBp, type Cents } from '../money/index.ts';
import { outsideBetween, type OutsideFlow, type SeriesPoint } from './networth.ts';

/** Days the savings rate is averaged over. */
export const RATE_WINDOW_DAYS = 90;
const MIN_HISTORY_DAYS = 14;
const DAYS_PER_MONTH = 30;

/**
 * Average change per month ("aktuelle Sparrate") from a value history: the change over the
 * last 90 days, scaled to 30 days. With less history the available span is used; with fewer
 * than 14 days there is no meaningful rate (null). Accounts and shares that are only new in the
 * app (`entered`) were not saved in that time and do not count.
 */
export function monthlyRate(
	series: readonly SeriesPoint[],
	today: string,
	entered: readonly OutsideFlow[] = []
): Cents | null {
	const upTo = series.filter((point) => point.date <= today);
	if (upTo.length === 0) return null;
	const last = upTo[upTo.length - 1];
	const windowStart = addDays(today, -RATE_WINDOW_DAYS);
	const first = upTo.find((point) => point.date >= windowStart) ?? upTo[0];
	const days = diffDays(first.date, last.date);
	if (days < MIN_HISTORY_DAYS) return null;
	const saved = last.valueCents - first.valueCents - outsideBetween(entered, first.date, last.date);
	return cents(Number(divRound(BigInt(saved) * BigInt(DAYS_PER_MONTH), BigInt(days))));
}

export interface GoalStatus {
	/** Share of the target reached in basis points (can exceed 10 000). */
	progressBp: number;
	remainingCents: Cents;
	reached: boolean;
	/** Months until the target at the current rate; null when the rate is unknown or not positive. */
	monthsNeeded: number | null;
	expectedDate: string | null;
	/** What would have to be saved per month to make the target date; null without a date. */
	requiredMonthlyCents: Cents | null;
	/** Whether the current rate is enough for the target date; null when that cannot be said. */
	onTrack: boolean | null;
}

export function goalStatus(input: {
	currentCents: Cents;
	targetCents: Cents;
	monthlyRateCents: Cents | null;
	today: string;
	targetDate: string | null;
}): GoalStatus {
	const { currentCents, targetCents, monthlyRateCents, today, targetDate } = input;
	const remaining = cents(Math.max(0, targetCents - currentCents));
	const reached = remaining === 0;
	const progressBp = ratioBp(cents(Math.max(0, currentCents)), targetCents) ?? 0;

	let monthsNeeded: number | null = null;
	let expectedDate: string | null = null;
	if (reached) monthsNeeded = 0;
	else if (monthlyRateCents !== null && monthlyRateCents > 0) {
		monthsNeeded = Math.ceil(remaining / monthlyRateCents);
		// far-away forecasts (more than 100 years) are not worth a date
		expectedDate = monthsNeeded <= 1200 ? addMonths(today, monthsNeeded) : null;
	}

	let requiredMonthlyCents: Cents | null = null;
	let onTrack: boolean | null = null;
	if (targetDate && !reached) {
		const daysLeft = diffDays(today, targetDate);
		if (daysLeft <= 0) onTrack = false;
		else {
			requiredMonthlyCents = cents(
				Number(divRound(BigInt(remaining) * BigInt(DAYS_PER_MONTH), BigInt(daysLeft)))
			);
			if (monthlyRateCents !== null) onTrack = monthlyRateCents >= requiredMonthlyCents;
		}
	} else if (reached) onTrack = true;

	return {
		progressBp,
		remainingCents: remaining,
		reached,
		monthsNeeded,
		expectedDate,
		requiredMonthlyCents,
		onTrack
	};
}
