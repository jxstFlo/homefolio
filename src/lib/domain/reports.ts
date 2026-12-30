import { cents, ratioBp, sumCents, type Cents } from '../money/index.ts';
import { t } from '#lib/i18n/reports/index.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';

export interface CategoryTotal {
	month: string;
	type: 'expense' | 'income';
	categoryId: string | null;
	/** Signed: expenses negative, income positive. */
	totalCents: Cents;
}

export interface ReportCategory {
	id: string;
	parentId: string | null;
	name: string;
	color: string;
}

/**
 * Savings rate = (income − expenses) / income, in basis points. Negative when more was
 * spent than earned; null when there was no income (a rate would be meaningless).
 */
export function savingsRateBp(income: Cents, expenses: Cents): number | null {
	if (income <= 0) return null;
	return ratioBp(cents(income - expenses), income);
}

export interface MonthSummary {
	month: string;
	incomeCents: Cents;
	/** Positive number. */
	expenseCents: Cents;
	balanceCents: Cents;
	savingsRateBp: number | null;
}

/** Income, expenses, balance and savings rate for each of the given months. */
export function monthSummaries(
	totals: readonly CategoryTotal[],
	months: readonly string[]
): MonthSummary[] {
	return months.map((month) => {
		const own = totals.filter((row) => row.month === month);
		const income = sumCents(own.filter((r) => r.type === 'income').map((r) => r.totalCents));
		const expense = cents(
			-sumCents(own.filter((r) => r.type === 'expense').map((r) => r.totalCents)) || 0
		);
		return {
			month,
			incomeCents: income,
			expenseCents: expense,
			balanceCents: cents(income - expense),
			savingsRateBp: savingsRateBp(income, expense)
		};
	});
}

export function summarize(totals: readonly CategoryTotal[]): Omit<MonthSummary, 'month'> {
	const income = sumCents(totals.filter((r) => r.type === 'income').map((r) => r.totalCents));
	const expense = cents(
		-sumCents(totals.filter((r) => r.type === 'expense').map((r) => r.totalCents)) || 0
	);
	return {
		incomeCents: income,
		expenseCents: expense,
		balanceCents: cents(income - expense),
		savingsRateBp: savingsRateBp(income, expense)
	};
}

export interface CategorySlice {
	/** Null = bookings without a category. */
	id: string | null;
	name: string;
	color: string;
	/** Positive amount. */
	totalCents: Cents;
	shareBp: number;
}

const UNCATEGORIZED = {
	get name() {
		return commonTexts.noCategory;
	},
	color: '#94a3b8'
};

/**
 * Totals per top-level category (sub-categories count towards their parent), largest first.
 * Categories whose bookings cancel out to zero or less (e.g. refunds) are left out.
 */
export function categoryBreakdown(
	totals: readonly CategoryTotal[],
	categories: readonly ReportCategory[],
	type: 'expense' | 'income'
): CategorySlice[] {
	const byId = new Map(categories.map((category) => [category.id, category]));
	const sums = new Map<string | null, number>();
	for (const row of totals) {
		if (row.type !== type) continue;
		const category = row.categoryId ? byId.get(row.categoryId) : undefined;
		const top = category
			? category.parentId
				? (byId.get(category.parentId) ?? category)
				: category
			: undefined;
		const key = top?.id ?? null;
		sums.set(key, (sums.get(key) ?? 0) + (type === 'expense' ? -row.totalCents : row.totalCents));
	}
	const positive = [...sums.entries()].filter(([, total]) => total > 0);
	const grand = cents(positive.reduce((sum, [, total]) => sum + total, 0));
	return positive
		.map(([id, total]) => {
			const category = id ? byId.get(id) : undefined;
			return {
				id,
				name: category?.name ?? UNCATEGORIZED.name,
				color: category?.color ?? UNCATEGORIZED.color,
				totalCents: cents(total),
				shareBp: ratioBp(cents(total), grand) ?? 0
			};
		})
		.sort((a, b) => b.totalCents - a.totalCents || a.name.localeCompare(b.name, 'de'));
}

export interface FlowNode {
	name: string;
	color: string;
}

export interface FlowLink {
	source: string;
	target: string;
	valueCents: Cents;
}

/**
 * Money flow for the Sankey chart: income categories → "Verfügbar" → expense categories.
 * What is left flows to "Gespart"; if more was spent than earned, the gap comes
 * "Aus Erspartem". Both sides of the hub always add up to the same amount.
 */
export function moneyFlow(
	income: readonly CategorySlice[],
	expenses: readonly CategorySlice[]
): { nodes: FlowNode[]; links: FlowLink[] } {
	const totalIncome = sumCents(income.map((slice) => slice.totalCents));
	const totalExpenses = sumCents(expenses.map((slice) => slice.totalCents));
	if (totalIncome === 0 && totalExpenses === 0) return { nodes: [], links: [] };

	const nodes: FlowNode[] = [{ name: t.flowHub, color: '#64748b' }];
	const links: FlowLink[] = [];
	// A category name could appear on both sides; the suffix keeps node names unique.
	for (const slice of income) {
		const name = slice.name + t.incomeSuffix;
		nodes.push({ name, color: slice.color });
		links.push({ source: name, target: t.flowHub, valueCents: slice.totalCents });
	}
	if (totalExpenses > totalIncome) {
		nodes.push({ name: t.flowFromSavings, color: '#c62828' });
		links.push({
			source: t.flowFromSavings,
			target: t.flowHub,
			valueCents: cents(totalExpenses - totalIncome)
		});
	}
	for (const slice of expenses) {
		nodes.push({ name: slice.name, color: slice.color });
		links.push({ source: t.flowHub, target: slice.name, valueCents: slice.totalCents });
	}
	if (totalIncome > totalExpenses) {
		nodes.push({ name: t.flowSaved, color: '#15803d' });
		links.push({
			source: t.flowHub,
			target: t.flowSaved,
			valueCents: cents(totalIncome - totalExpenses)
		});
	}
	return { nodes, links };
}
