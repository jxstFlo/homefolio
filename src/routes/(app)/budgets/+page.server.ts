import { addMonthsToMonth, formatMonth, isIsoMonth, monthOf, toIsoDate } from '#lib/dates.ts';
import { budgetLevel, budgetUsedBp } from '#lib/domain/budgets.ts';
import { categoryPath } from '#lib/domain/categories.ts';
import { getDb } from '#lib/server/db.ts';
import { budgetOverview, budgetTotals } from '#lib/server/services/budgets.ts';
import { listCategories } from '#lib/server/services/categories.ts';
import type { PageServerLoad } from './$types';

const monthFrom = (url: URL, today: string) => {
	const param = url.searchParams.get('monat');
	return isIsoMonth(param) ? param : monthOf(today);
};

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const today = toIsoDate();
	const month = monthFrom(url, today);
	const budgets = budgetOverview(db, month, today);
	const used = new Set(budgets.map((b) => b.categoryId));
	const all = listCategories(db);
	const { availableCents: available, spentCents: spent } = budgetTotals(budgets);
	return {
		month,
		monthLabel: formatMonth(month),
		isCurrent: month === monthOf(today),
		previous: addMonthsToMonth(month, -1),
		next: addMonthsToMonth(month, 1),
		budgets,
		total: {
			availableCents: available,
			spentCents: spent,
			usedBp: budgetUsedBp(spent, available),
			level: budgetLevel(spent, available)
		},
		categories: all
			.filter((c) => c.kind === 'expense' && !used.has(c.id))
			.map((c) => ({ id: c.id, path: categoryPath(c, all) }))
			.sort((a, b) => a.path.localeCompare(b.path, 'de')),
		ok: url.searchParams.has('ok')
	};
};
