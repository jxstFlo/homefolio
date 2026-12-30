import { cents, sumCents, type Cents } from '../money/index.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t } from '#lib/i18n/bookings/index.ts';

export type EntryType = 'expense' | 'income' | 'transfer';

export const ENTRY_TYPE_LABELS: Record<EntryType | 'adjustment', string> = {
	get expense() {
		return commonTexts.expense;
	},
	get income() {
		return commonTexts.income;
	},
	get transfer() {
		return commonTexts.transfer;
	},
	get adjustment() {
		return commonTexts.correction;
	}
};

/**
 * The user always types a positive amount. In the database an expense (and the outgoing
 * side of a transfer) is negative, income is positive.
 */
export function signedAmount(type: EntryType, amount: Cents): Cents {
	return cents(type === 'income' ? Math.abs(amount) : -Math.abs(amount) || 0);
}

export interface SplitLine {
	categoryId: string;
	amountCents: Cents;
}

/**
 * A split booking distributes the total over several categories.
 * Returns an error message, or null when the split is valid.
 */
export function validateSplits(total: Cents, splits: readonly SplitLine[]): string | null {
	if (splits.length < 2) return t.splitMinimum;
	if (splits.some((split) => split.amountCents <= 0)) {
		return t.splitPositive;
	}
	const sum = sumCents(splits.map((split) => split.amountCents));
	if (sum !== total) return t.splitSum;
	return null;
}

export interface DayRow {
	date: string;
	amountCents: Cents;
	type: 'expense' | 'income' | 'transfer' | 'adjustment';
}

export interface DayGroup<T> {
	date: string;
	/** Income minus expenses of the day. Transfers and corrections do not count. */
	sumCents: Cents;
	rows: T[];
}

/** Groups rows (already sorted, newest first) by day and adds the daily sum. */
export function groupByDay<T extends DayRow>(rows: readonly T[]): DayGroup<T>[] {
	const groups: DayGroup<T>[] = [];
	for (const row of rows) {
		let group = groups[groups.length - 1];
		if (!group || group.date !== row.date) {
			group = { date: row.date, sumCents: cents(0), rows: [] };
			groups.push(group);
		}
		group.rows.push(row);
		if (row.type === 'expense' || row.type === 'income') {
			group.sumCents = cents(group.sumCents + row.amountCents);
		}
	}
	return groups;
}
