import { addMonthsToMonth, daysInMonth, monthOf } from '../dates.ts';
import { cents, type Cents } from '../money/index.ts';

export type BudgetLevel = 'ok' | 'warn' | 'over';

export const WARN_AT_BP = 8_000; // 80 %
export const OVER_AT_BP = 10_000; // 100 %

/**
 * Used share of a budget in basis points, cut off instead of rounded: 99,996 % must not read as
 * 100 %. Null when nothing is available.
 */
export function budgetUsedBp(spent: Cents, available: Cents): number | null {
	if (available === 0) return null;
	return Number((BigInt(spent) * 10_000n) / BigInt(available));
}

/** Green below 80 %, yellow from 80 %, red from exactly 100 % of the available amount. */
export function budgetLevel(spent: Cents, available: Cents): BudgetLevel {
	if (available <= 0) return spent > 0 ? 'over' : 'ok';
	const reached = (bp: number) => BigInt(spent) * 10_000n >= BigInt(available) * BigInt(bp);
	return reached(OVER_AT_BP) ? 'over' : reached(WARN_AT_BP) ? 'warn' : 'ok';
}

export interface BudgetMonthInput {
	/** First month the budget applies to (`YYYY-MM`). */
	startMonth: string;
	/** Month to evaluate. */
	month: string;
	rollover: boolean;
	/** Budget amount of a month (default amount or the override for that month). */
	amountFor: (month: string) => Cents;
	/** Expenses of a month in the budget's categories (positive number). */
	spentFor: (month: string) => Cents;
}

export interface BudgetMonth {
	budgetCents: Cents;
	/** Unspent rest carried over from earlier months (never negative). */
	carryCents: Cents;
	availableCents: Cents;
	spentCents: Cents;
	remainingCents: Cents;
}

/**
 * Budget of one month. With carry-over, what was left at the end of a month is added to the
 * next one; overspending is not carried (a bad month does not shrink the next budget).
 */
export function budgetMonth(input: BudgetMonthInput): BudgetMonth {
	let carry = 0;
	if (input.rollover) {
		for (let m = input.startMonth; m < input.month; m = addMonthsToMonth(m, 1)) {
			carry = Math.max(0, input.amountFor(m) + carry - input.spentFor(m));
		}
	}
	const budget = input.amountFor(input.month);
	const spent = input.spentFor(input.month);
	const available = budget + carry;
	return {
		budgetCents: budget,
		carryCents: cents(carry),
		availableCents: cents(available),
		spentCents: spent,
		remainingCents: cents(available - spent)
	};
}

export interface BudgetProgress {
	level: BudgetLevel;
	/** Share used in basis points (can exceed 10 000); null when nothing is available. */
	usedBp: number | null;
	/** What may still be spent per remaining day of the month; null for past months. */
	perDayCents: Cents | null;
	daysLeft: number;
}

/** Progress of a budget, including "rest per day until the end of the month". */
export function budgetProgress(month: BudgetMonth, monthId: string, today: string): BudgetProgress {
	const [year, monthNumber] = monthId.split('-').map(Number);
	const days = daysInMonth(year, monthNumber);
	const current = monthOf(today);
	const daysLeft =
		monthId < current ? 0 : monthId > current ? days : days - Number(today.slice(8, 10)) + 1;
	return {
		level: budgetLevel(month.spentCents, month.availableCents),
		usedBp: budgetUsedBp(month.spentCents, month.availableCents),
		perDayCents:
			// cut off: rounded up, the days would add up to more than is left
			daysLeft === 0 ? null : cents(Math.floor(Math.max(0, month.remainingCents) / daysLeft)),
		daysLeft
	};
}
