import type { Interval } from '../db/schema.ts';
import { addDays, addMonths, diffDays, monthOf } from '../dates.ts';
import { mulCents, type Cents } from '../money/index.ts';
import { t } from '#lib/i18n/common/index.ts';

export const INTERVAL_LABELS: Record<Interval, string> = {
	get weekly() {
		return t.weekly;
	},
	get monthly() {
		return t.monthly;
	},
	get quarterly() {
		return t.quarterly;
	},
	get yearly() {
		return t.yearly;
	}
};

const MONTHS: Record<Exclude<Interval, 'weekly'>, number> = {
	monthly: 1,
	quarterly: 3,
	yearly: 12
};

/**
 * The due date after `current`. Month-based intervals keep the wanted day of the month and
 * fall back to the last day in shorter months (31 → 30 April → 31 May).
 */
export function nextOccurrence(
	interval: Interval,
	current: string,
	dayOfMonth: number | null
): string {
	if (interval === 'weekly') return addDays(current, 7);
	return addMonths(current, MONTHS[interval], dayOfMonth ?? undefined);
}

/**
 * First due date on or after the start date. With a day of the month, the first run is that
 * day in the start month – or in the following month if it has already passed.
 */
export function firstDueDate(
	interval: Interval,
	startDate: string,
	dayOfMonth: number | null
): string {
	if (interval === 'weekly' || dayOfMonth === null) return startDate;
	const inStartMonth = addMonths(startDate, 0, dayOfMonth);
	return inStartMonth >= startDate ? inStartMonth : addMonths(startDate, 1, dayOfMonth);
}

export interface PlannedOrder {
	interval: Interval;
	dayOfMonth: number | null;
	startDate: string;
	active: boolean;
}

/** The week (its Monday) or month a run belongs to. */
function periodOf(interval: Interval, date: string): string {
	if (interval !== 'weekly') return monthOf(date);
	// 5 January 1970 was a Monday
	return addDays(date, -(((diffDays('1970-01-05', date) % 7) + 7) % 7));
}

/**
 * Next due date after an order was edited:
 * - new schedule: the first date from today on, but not in a week or month that has already had
 *   its run (moving the day from the 1st to the 15th does not book the month twice),
 * - switched on again after a pause: the first date from today on – the pause is not caught up,
 * - otherwise unchanged, so days missed while the server was off are still caught up.
 */
export function dueDateAfterEdit(
	before: PlannedOrder & { nextDueDate: string },
	after: PlannedOrder,
	lastRun: string | null,
	today: string
): string {
	const scheduleChanged =
		before.interval !== after.interval ||
		before.dayOfMonth !== after.dayOfMonth ||
		before.startDate !== after.startDate;
	if (!scheduleChanged && (before.active || !after.active)) return before.nextDueDate;
	const alreadyRun = (date: string) =>
		scheduleChanged &&
		lastRun !== null &&
		(date <= lastRun ||
			(before.interval === after.interval &&
				periodOf(after.interval, date) <= periodOf(after.interval, lastRun)));
	let next = scheduleChanged
		? firstDueDate(after.interval, after.startDate, after.dayOfMonth)
		: before.nextDueDate;
	while (next < today || alreadyRun(next))
		next = nextOccurrence(after.interval, next, after.dayOfMonth);
	return next;
}

export interface Schedule {
	interval: Interval;
	dayOfMonth: number | null;
	nextDueDate: string;
	endDate: string | null;
}

export interface DueResult {
	/** All dates that are due up to and including today, oldest first. */
	dates: string[];
	/** The next due date after today. */
	nextDueDate: string;
	/** True when the end date has been passed – nothing will be due any more. */
	finished: boolean;
}

/**
 * Which runs are due? Also catches up on days the server was off: every missed date is
 * returned exactly once, because the caller stores `nextDueDate` afterwards.
 */
export function dueDates(schedule: Schedule, today: string, limit = 400): DueResult {
	const dates: string[] = [];
	let next = schedule.nextDueDate;
	while (next <= today && (schedule.endDate === null || next <= schedule.endDate)) {
		if (dates.length >= limit) break;
		dates.push(next);
		next = nextOccurrence(schedule.interval, next, schedule.dayOfMonth);
	}
	return {
		dates,
		nextDueDate: next,
		finished: schedule.endDate !== null && next > schedule.endDate
	};
}

export const RUNS_PER_YEAR: Record<Interval, number> = {
	weekly: 52,
	monthly: 12,
	quarterly: 4,
	yearly: 1
};

/** What a recurring amount costs per year: weekly × 52, monthly × 12, quarterly × 4. */
export function yearlyAmount(amount: Cents, interval: Interval): Cents {
	return mulCents(amount, RUNS_PER_YEAR[interval]);
}

/** Average per month (a twelfth of the yearly amount, rounded to the cent). */
export function monthlyAmount(amount: Cents, interval: Interval): Cents {
	return mulCents(yearlyAmount(amount, interval), 1, 12);
}
