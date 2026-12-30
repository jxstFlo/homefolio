import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import {
	budgets,
	categories,
	recurring,
	templates,
	transactions,
	transactionSplits,
	type CategoryKind
} from '#lib/db/schema.ts';
import {
	ADJUSTMENT_CATEGORY,
	DEFAULT_CATEGORIES,
	shownName,
	storedName,
	type DefaultCategoryKey
} from '#lib/domain/categories.ts';
import { uuidTime, uuidv7 } from '#lib/ids.ts';
import { getSetting, setSetting } from '../settings.ts';
import { t } from '#lib/i18n/categories/index.ts';

export type Category = typeof categories.$inferSelect;

/** `name` is the name to show from here on. */
const shown = (category: Category): Category => ({ ...category, name: shownName(category) });

export class CategoryError extends Error {}

/** Creates the default categories once, when the table is still empty. */
export function seedDefaultCategories(db: Db): number {
	if (db.select({ id: categories.id }).from(categories).limit(1).get()) return 0;
	let created = 0;
	db.transaction((tx) => {
		DEFAULT_CATEGORIES.forEach((entry, index) => {
			const id = uuidv7();
			tx.insert(categories)
				.values({
					id,
					parentId: null,
					name: storedName(entry.key),
					defaultKey: entry.key,
					kind: entry.kind,
					color: entry.color,
					icon: entry.icon,
					sortOrder: index
				})
				.run();
			created++;
			(entry.children ?? []).forEach((item, childIndex) => {
				const child = typeof item === 'string' ? { key: item, icon: entry.icon } : item;
				tx.insert(categories)
					.values({
						id: uuidv7(),
						parentId: id,
						name: storedName(child.key),
						defaultKey: child.key,
						kind: entry.kind,
						color: entry.color,
						icon: child.icon,
						sortOrder: childIndex
					})
					.run();
				created++;
			});
		});
	});
	return created;
}

/**
 * Databases from before the app spoke English do not know yet which categories it created itself.
 * Runs once. In doubt a category counts as made by the user: it must be exactly as the app creates
 * it (name, kind, parent, place in the list) and as old as the first start, when all of them were
 * created at once. So one the user made keeps its name even if it is the same word.
 */
export function markDefaultCategories(db: Db): number {
	if (getSetting(db, 'default_categories_marked')) return 0;
	const all = db.select().from(categories).all();
	const firstStart = Math.min(...all.map((category) => uuidTime(category.id)));
	const mark = (
		key: DefaultCategoryKey,
		kind: CategoryKind,
		parentId: string | null,
		sortOrder: number
	) => {
		const found = all.find(
			(c) =>
				c.name === storedName(key) &&
				c.kind === kind &&
				c.parentId === parentId &&
				// the one for corrections is also created later, when it is missing
				(kind === 'system' ||
					(c.sortOrder === sortOrder && uuidTime(c.id) - firstStart < FIRST_START_MS))
		);
		if (found && !found.defaultKey) {
			db.update(categories).set({ defaultKey: key }).where(eq(categories.id, found.id)).run();
			marked++;
		}
		return found;
	};
	let marked = 0;
	db.transaction(() => {
		DEFAULT_CATEGORIES.forEach((entry, index) => {
			const parent = mark(entry.key, entry.kind, null, index);
			(entry.children ?? []).forEach((item, childIndex) => {
				// below a renamed parent the subcategories are still the ones of the app
				const key = typeof item === 'string' ? item : item.key;
				const parentId =
					parent?.id ??
					all.find(
						(c) =>
							c.parentId === null &&
							c.sortOrder === index &&
							uuidTime(c.id) - firstStart < FIRST_START_MS
					)?.id;
				if (parentId) mark(key, entry.kind, parentId, childIndex);
			});
		});
		setSetting(db, 'default_categories_marked', true);
	});
	return marked;
}

/** All default categories are created within this time, also on a slow server. */
const FIRST_START_MS = 5000;

export function listCategories(db: Db, options: { includeArchived?: boolean } = {}): Category[] {
	return db
		.select()
		.from(categories)
		.where(options.includeArchived ? undefined : isNull(categories.archivedAt))
		.orderBy(asc(categories.sortOrder), asc(categories.name))
		.all()
		.map(shown);
}

export function getCategory(db: Db, id: string): Category | undefined {
	const row = db.select().from(categories).where(eq(categories.id, id)).get();
	return row && shown(row);
}

/** The system category for balance corrections; created on demand for old databases. */
export function adjustmentCategory(db: Db): Category {
	const existing = db
		.select()
		.from(categories)
		.where(and(eq(categories.kind, 'system'), eq(categories.name, ADJUSTMENT_CATEGORY)))
		.get();
	if (existing) return shown(existing);
	const row = {
		id: uuidv7(),
		parentId: null,
		name: ADJUSTMENT_CATEGORY,
		defaultKey: 'correction',
		kind: 'system' as const,
		color: '#64748b',
		icon: 'settings',
		sortOrder: 999,
		archivedAt: null
	};
	db.insert(categories).values(row).run();
	return shown(row);
}

const INTEREST_CATEGORY = storedName('interest');

/**
 * The category interest is booked in and counted from. It is found by its name until it is
 * renamed for the first time; from then on the app remembers which one it is.
 */
export function interestCategory(db: Db): Category | undefined {
	const id = getSetting(db, 'interest_category_id');
	const known = id ? getCategory(db, id) : undefined;
	if (known?.kind === 'income') return known;
	const row = db
		.select()
		.from(categories)
		.where(and(eq(categories.kind, 'income'), eq(categories.name, INTEREST_CATEGORY)))
		.get();
	return row && shown(row);
}

export interface CategoryInput {
	name: string;
	kind: Exclude<CategoryKind, 'system'>;
	parentId: string | null;
	color: string;
	icon: string;
}

function assertValidParent(db: Db, input: CategoryInput, ownId: string | null): void {
	if (!input.parentId) return;
	if (input.parentId === ownId) throw new CategoryError(t.ownParent);
	const parent = getCategory(db, input.parentId);
	if (!parent) throw new CategoryError(t.parentGone);
	if (parent.parentId) throw new CategoryError(t.twoLevels);
	if (parent.kind !== input.kind) {
		throw new CategoryError(t.sameKind);
	}
	if (
		ownId &&
		db.select({ id: categories.id }).from(categories).where(eq(categories.parentId, ownId)).get()
	) {
		throw new CategoryError(t.hasChildren);
	}
}

export function createCategory(db: Db, input: CategoryInput): string {
	assertValidParent(db, input, null);
	const id = uuidv7();
	const max = db
		.select({ max: sql<number>`coalesce(max(${categories.sortOrder}), 0)` })
		.from(categories)
		.get();
	db.insert(categories)
		.values({ id, ...input, sortOrder: (max?.max ?? 0) + 1 })
		.run();
	return id;
}

/** Does anything belong to the category or one of its subcategories? */
function isUsed(db: Db, id: string): boolean {
	const ids = categoryWithChildren(db, id);
	const booking = db
		.select({ id: transactions.id })
		.from(transactions)
		.where(and(inArray(transactions.categoryId, ids), isNull(transactions.deletedAt)))
		.limit(1)
		.get();
	const split = db
		.select({ id: transactionSplits.id })
		.from(transactionSplits)
		.innerJoin(transactions, eq(transactions.id, transactionSplits.transactionId))
		.where(and(inArray(transactionSplits.categoryId, ids), isNull(transactions.deletedAt)))
		.limit(1)
		.get();
	return (
		booking !== undefined ||
		split !== undefined ||
		[budgets, templates, recurring].some(
			(table) =>
				db
					.select({ id: table.id })
					.from(table)
					.where(inArray(table.categoryId, ids))
					.limit(1)
					.get() !== undefined
		)
	);
}

export function updateCategory(db: Db, id: string, input: CategoryInput): void {
	const existing = getCategory(db, id);
	if (!existing || existing.kind === 'system') throw new CategoryError(t.notEditable);
	assertValidParent(db, input, id);
	if (existing.kind !== input.kind && isUsed(db, id)) {
		throw new CategoryError(t.kindInUse);
	}
	const forInterest = interestCategory(db)?.id === id;
	// The form shows the translated name: saved unchanged, it stays the one of the app.
	const { name, ...rest } = input;
	const named = name === existing.name ? rest : { ...input, defaultKey: null };
	db.transaction((tx) => {
		if (forInterest) setSetting(db, 'interest_category_id', id);
		tx.update(categories).set(named).where(eq(categories.id, id)).run();
		// Children always share the kind of their parent.
		tx.update(categories).set({ kind: input.kind }).where(eq(categories.parentId, id)).run();
	});
}

export function setCategoryArchived(db: Db, id: string, archived: boolean): void {
	const existing = getCategory(db, id);
	if (!existing || existing.kind === 'system') throw new CategoryError(t.notArchivable);
	db.update(categories)
		.set({ archivedAt: archived ? new Date().toISOString() : null })
		.where(eq(categories.id, id))
		.run();
}

/**
 * Merges `sourceId` into `targetId`: all bookings, splits, templates and standing orders move
 * to the target, then the source is deleted. Children of the source move under the target
 * (or next to it, if the target is itself a child).
 */
export function mergeCategories(db: Db, sourceId: string, targetId: string): void {
	if (sourceId === targetId) throw new CategoryError(t.otherTarget);
	const source = getCategory(db, sourceId);
	const target = getCategory(db, targetId);
	if (!source || !target) throw new CategoryError(t.missing);
	if (source.kind === 'system' || target.kind === 'system') {
		throw new CategoryError(t.systemNotMergeable);
	}
	if (source.kind !== target.kind) {
		throw new CategoryError(t.mergeSameKind);
	}
	if (target.parentId === sourceId) {
		throw new CategoryError(t.mergeIntoChild);
	}
	// Merged into a new, empty category: the same as renaming it. In a category that already holds
	// other income the interest could no longer be told apart for the tax estimate.
	const movesInterest = interestCategory(db)?.id === sourceId;
	if (movesInterest && isUsed(db, targetId)) {
		throw new CategoryError(t.interestTarget(source.name));
	}
	// The subcategories would move beside the target (only two levels) and no longer count.
	if (movesInterest && target.parentId && categoryWithChildren(db, sourceId).length > 1) {
		throw new CategoryError(t.interestChildren(source.name));
	}
	db.transaction((tx) => {
		if (movesInterest) setSetting(db, 'interest_category_id', targetId);
		tx.update(transactions)
			.set({ categoryId: targetId })
			.where(eq(transactions.categoryId, sourceId))
			.run();
		tx.update(transactionSplits)
			.set({ categoryId: targetId })
			.where(eq(transactionSplits.categoryId, sourceId))
			.run();
		tx.update(templates)
			.set({ categoryId: targetId })
			.where(eq(templates.categoryId, sourceId))
			.run();
		tx.update(recurring)
			.set({ categoryId: targetId })
			.where(eq(recurring.categoryId, sourceId))
			.run();
		// A category has at most one budget: keep the target's, otherwise move the source's.
		const targetBudget = tx
			.select({ id: budgets.id })
			.from(budgets)
			.where(eq(budgets.categoryId, targetId))
			.get();
		if (targetBudget) tx.delete(budgets).where(eq(budgets.categoryId, sourceId)).run();
		else
			tx.update(budgets)
				.set({ categoryId: targetId })
				.where(eq(budgets.categoryId, sourceId))
				.run();
		tx.update(categories)
			.set({ parentId: target.parentId ?? targetId })
			.where(eq(categories.parentId, sourceId))
			.run();
		tx.delete(categories).where(eq(categories.id, sourceId)).run();
	});
}

/** Ids of a category and its children – a filter or budget on a parent covers both. */
export function categoryWithChildren(db: Db, id: string): string[] {
	const children = db
		.select({ id: categories.id })
		.from(categories)
		.where(eq(categories.parentId, id))
		.all();
	return [id, ...children.map((child) => child.id)];
}

/** How often each category was used since `since` – orders the tiles of the quick entry. */
export function categoryUsage(db: Db, since: string): Map<string, number> {
	const rows = db
		.select({ categoryId: transactions.categoryId, count: sql<number>`count(*)` })
		.from(transactions)
		.where(and(isNull(transactions.deletedAt), sql`${transactions.date} >= ${since}`))
		.groupBy(transactions.categoryId)
		.all();
	return new Map(rows.filter((row) => row.categoryId).map((row) => [row.categoryId!, row.count]));
}
