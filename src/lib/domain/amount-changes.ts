// Planned amounts of standing orders and savings plans: "from this day on it is 15,99 €".
// Every run is booked with the amount of its own due date, so runs that are caught up later
// are right as well, and bookings that already exist never change.

import { sumCents, type Cents } from '../money/index.ts';
import { nextOccurrence, RUNS_PER_YEAR, type Schedule } from './recurring.ts';

/** From `validFrom` (inclusive) on this amount applies, until the next change. */
export interface AmountChange {
	validFrom: string;
	amountCents: Cents;
}

export interface AmountPlan {
	/** The amount before the first change. */
	baseCents: Cents;
	/** In any order; at most one per day. */
	changes: readonly AmountChange[];
}

type Runs = Pick<Schedule, 'interval' | 'dayOfMonth' | 'nextDueDate'>;

/** The latest change that applies on a day; undefined = still the first amount. */
export function changeOn<T extends AmountChange>(
	changes: readonly T[],
	date: string
): T | undefined {
	let latest: T | undefined;
	for (const change of changes) {
		if (change.validFrom <= date && (!latest || change.validFrom > latest.validFrom))
			latest = change;
	}
	return latest;
}

export function amountOn(plan: AmountPlan, date: string): Cents {
	return changeOn(plan.changes, date)?.amountCents ?? plan.baseCents;
}

/** The next day after `today` on which the amount really becomes a different one. */
export function nextAmountChange(plan: AmountPlan, today: string): AmountChange | null {
	const now = amountOn(plan, today);
	let next: AmountChange | null = null;
	for (const { validFrom, amountCents } of plan.changes) {
		if (validFrom > today && amountCents !== now && (!next || validFrom < next.validFrom))
			next = { validFrom, amountCents };
	}
	return next;
}

/** The first run on or after a day. */
export function firstDueOnOrAfter(runs: Runs, date: string): string {
	let due = runs.nextDueDate;
	while (due < date) due = nextOccurrence(runs.interval, due, runs.dayOfMonth);
	return due;
}

/**
 * What the next twelve months cost: every run with the amount of its due date. Without a
 * planned change this is simply the amount × runs per year.
 */
export function amountPerYear(plan: AmountPlan, runs: Runs, today: string): Cents {
	let due = firstDueOnOrAfter(runs, today);
	const amounts: Cents[] = [];
	for (let run = 0; run < RUNS_PER_YEAR[runs.interval]; run++) {
		amounts.push(amountOn(plan, due));
		due = nextOccurrence(runs.interval, due, runs.dayOfMonth);
	}
	return sumCents(amounts);
}
