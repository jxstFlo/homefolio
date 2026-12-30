import type { Db } from '#lib/db/client.ts';
import {
	addMonthsToMonth,
	firstDayOfMonth,
	lastDayOfMonth,
	monthOf,
	monthRange
} from '#lib/dates.ts';
import {
	categoryBreakdown,
	moneyFlow,
	monthSummaries,
	summarize,
	type ReportCategory
} from '#lib/domain/reports.ts';
import { cents } from '#lib/money/index.ts';
import { categoryWithChildren, listCategories } from './categories.ts';
import { monthlyCategoryTotals } from './ledger.ts';

function reportCategories(db: Db): ReportCategory[] {
	return listCategories(db, { includeArchived: true }).map((category) => ({
		id: category.id,
		parentId: category.parentId,
		name: category.name,
		color: category.color
	}));
}

/** Income, expenses, balance and savings rate of one month (for the dashboard). */
export function monthOverview(db: Db, month: string) {
	return summarize(monthlyCategoryTotals(db, firstDayOfMonth(month), lastDayOfMonth(month)));
}

/**
 * Everything the reports page shows for a period: totals, categories, money flow, and the
 * twelve months up to the end of the period for the trend charts.
 */
export function periodReport(db: Db, from: string, to: string, trendCategoryId: string | null) {
	const categories = reportCategories(db);
	const totals = monthlyCategoryTotals(db, from, to);
	const expenses = categoryBreakdown(totals, categories, 'expense');
	const income = categoryBreakdown(totals, categories, 'income');

	const lastMonth = monthOf(to);
	const months = monthRange(addMonthsToMonth(lastMonth, -11), lastMonth);
	const trendTotals = monthlyCategoryTotals(
		db,
		firstDayOfMonth(months[0]),
		lastDayOfMonth(lastMonth)
	);

	const trendIds = trendCategoryId ? new Set(categoryWithChildren(db, trendCategoryId)) : null;
	const trendCategory = trendCategoryId
		? categories.find((c) => c.id === trendCategoryId)
		: undefined;

	return {
		summary: summarize(totals),
		expenses,
		income,
		flow: moneyFlow(income, expenses),
		months: monthSummaries(trendTotals, months),
		categoryTrend:
			trendIds && trendCategory
				? {
						name: trendCategory.name,
						color: trendCategory.color,
						months: months.map((month) => ({
							month,
							totalCents: cents(
								Math.abs(
									trendTotals
										.filter(
											(r) =>
												r.month === month && r.categoryId !== null && trendIds.has(r.categoryId)
										)
										.reduce((sum, r) => sum + r.totalCents, 0)
								)
							)
						}))
					}
				: null
	};
}
