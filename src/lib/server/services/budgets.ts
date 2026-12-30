import { shownName } from '#lib/domain/categories.ts';
import { and, eq } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { budgetOverrides, budgets, categories } from '#lib/db/schema.ts';
import {
	addMonthsToMonth,
	firstDayOfMonth,
	lastDayOfMonth,
	monthOf,
	monthRange,
	toIsoDate
} from '#lib/dates.ts';
import {
	budgetMonth,
	budgetProgress,
	type BudgetMonth,
	type BudgetProgress
} from '#lib/domain/budgets.ts';
import { uuidv7 } from '#lib/ids.ts';
import { cents, sumCents, type Cents } from '#lib/money/index.ts';
import { monthlyCategoryTotals } from './ledger.ts';
import { t as bookingsTexts } from '#lib/i18n/bookings/index.ts';
import { t } from '#lib/i18n/budgets/index.ts';

export type Budget = typeof budgets.$inferSelect;

export class BudgetError extends Error {}

export interface BudgetInput {
	categoryId: string;
	amountCents: Cents;
	rollover: boolean;
}

export function getBudget(db: Db, id: string): Budget | undefined {
	return db.select().from(budgets).where(eq(budgets.id, id)).get();
}

export function createBudget(db: Db, input: BudgetInput, startMonth: string): string {
	const category = db.select().from(categories).where(eq(categories.id, input.categoryId)).get();
	if (!category || category.kind !== 'expense')
		throw new BudgetError(bookingsTexts.expenseCategoryNeeded);
	if (
		db
			.select({ id: budgets.id })
			.from(budgets)
			.where(eq(budgets.categoryId, input.categoryId))
			.get()
	) {
		throw new BudgetError(t.exists);
	}
	const id = uuidv7();
	db.insert(budgets)
		.values({ id, ...input, startMonth })
		.run();
	return id;
}

/**
 * A new amount counts from `month` (the current one) on. Past months keep the amount they had,
 * stored as their own amount – otherwise a raise would create money left over in every one.
 */
export function updateBudget(
	db: Db,
	id: string,
	input: Pick<BudgetInput, 'amountCents' | 'rollover'>,
	month: string = monthOf(toIsoDate())
): void {
	const existing = getBudget(db, id);
	if (!existing) return;
	db.transaction((tx) => {
		if (existing.amountCents !== input.amountCents) {
			for (const past of monthRange(existing.startMonth, addMonthsToMonth(month, -1))) {
				tx.insert(budgetOverrides)
					.values({ id: uuidv7(), budgetId: id, month: past, amountCents: existing.amountCents })
					.onConflictDoNothing()
					.run();
			}
		}
		tx.update(budgets).set(input).where(eq(budgets.id, id)).run();
	});
}

export function deleteBudget(db: Db, id: string): void {
	db.delete(budgets).where(eq(budgets.id, id)).run();
}

/** Sets a different amount for one month; `null` removes the exception. */
export function setBudgetOverride(
	db: Db,
	budgetId: string,
	month: string,
	amountCents: Cents | null
): void {
	if (amountCents === null) {
		db.delete(budgetOverrides)
			.where(and(eq(budgetOverrides.budgetId, budgetId), eq(budgetOverrides.month, month)))
			.run();
		return;
	}
	db.insert(budgetOverrides)
		.values({ id: uuidv7(), budgetId, month, amountCents })
		.onConflictDoUpdate({
			target: [budgetOverrides.budgetId, budgetOverrides.month],
			set: { amountCents }
		})
		.run();
}

export interface BudgetStatus extends BudgetMonth, BudgetProgress {
	id: string;
	categoryId: string;
	categoryName: string;
	categoryColor: string;
	categoryIcon: string;
	rollover: boolean;
	defaultAmountCents: Cents;
	/** True when this month has its own amount. */
	overridden: boolean;
	/** True when the parent category has a budget too, which already includes this one. */
	insideParent: boolean;
}

/** Sum of all budgets; spending in a sub-category counts once, in the budget of its parent. */
export function budgetTotals(list: readonly BudgetStatus[]) {
	const own = list.filter((budget) => !budget.insideParent);
	return {
		availableCents: sumCents(own.map((budget) => budget.availableCents)),
		spentCents: sumCents(own.map((budget) => budget.spentCents)),
		remainingCents: sumCents(own.map((budget) => budget.remainingCents))
	};
}

/**
 * All budgets for a month with spending and progress. A budget on a parent category
 * also counts the spending of its sub-categories.
 */
export function budgetOverview(db: Db, month: string, today: string): BudgetStatus[] {
	const all = db
		.select({ budget: budgets, category: categories })
		.from(budgets)
		.innerJoin(categories, eq(categories.id, budgets.categoryId))
		.all();
	if (all.length === 0) return [];

	const overrides = db.select().from(budgetOverrides).all();
	const children = db
		.select({ id: categories.id, parentId: categories.parentId })
		.from(categories)
		.all();
	const earliest = all.reduce(
		(min, row) => (row.budget.startMonth < min ? row.budget.startMonth : min),
		month
	);
	const totals = monthlyCategoryTotals(db, firstDayOfMonth(earliest), lastDayOfMonth(month)).filter(
		(row) => row.type === 'expense'
	);

	return all
		.map(({ budget, category }) => {
			const ids = new Set([
				category.id,
				...children.filter((c) => c.parentId === category.id).map((c) => c.id)
			]);
			const spentFor = (m: string): Cents =>
				cents(
					-totals
						.filter((row) => row.month === m && row.categoryId !== null && ids.has(row.categoryId))
						.reduce((sum, row) => sum + row.totalCents, 0) || 0
				);
			const amountFor = (m: string): Cents =>
				overrides.find((o) => o.budgetId === budget.id && o.month === m)?.amountCents ??
				budget.amountCents;
			const startMonth = budget.startMonth <= month ? budget.startMonth : month;
			const state = budgetMonth({
				startMonth,
				month,
				rollover: budget.rollover,
				amountFor,
				spentFor
			});
			return {
				id: budget.id,
				categoryId: category.id,
				categoryName: shownName(category),
				categoryColor: category.color,
				categoryIcon: category.icon,
				rollover: budget.rollover,
				defaultAmountCents: budget.amountCents,
				overridden: overrides.some((o) => o.budgetId === budget.id && o.month === month),
				insideParent: all.some((row) => row.category.id === category.parentId),
				...state,
				...budgetProgress(state, month, today)
			};
		})
		.sort(
			(a, b) =>
				(b.usedBp ?? 0) - (a.usedBp ?? 0) || a.categoryName.localeCompare(b.categoryName, 'de')
		);
}
