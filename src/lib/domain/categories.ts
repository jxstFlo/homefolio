import type { CategoryKind } from '../db/schema.ts';
import type { IconName } from '../components/ui/icons.ts';
import { de } from '../i18n/categories/de.ts';
import { t } from '../i18n/categories/index.ts';

/** The categories of the first start; each has its name in the language files. */
export type DefaultCategoryKey = keyof typeof de.defaults;

export interface DefaultCategory {
	key: DefaultCategoryKey;
	kind: CategoryKind;
	color: string;
	icon: IconName;
	/** With an own symbol where the one of the parent does not fit. */
	children?: (DefaultCategoryKey | { key: DefaultCategoryKey; icon: IconName })[];
}

/**
 * What is stored in `categories.name`: always the German name, whatever language the app speaks. The
 * categories for interest, dividends and corrections are found by it.
 */
export const storedName = (key: DefaultCategoryKey): string => de.defaults[key];

/** The system category used by "Saldo abgleichen". */
export const ADJUSTMENT_CATEGORY = storedName('correction');

/**
 * The name to show: translated for a category the app created, as typed for all others – also when it
 * is the same word. Renaming takes the key away.
 */
export function shownName(category: { name: string; defaultKey: string | null }): string {
	const key = category.defaultKey as DefaultCategoryKey | null;
	return (key && t.defaults[key]) || category.name;
}

export const CATEGORY_COLORS = [
	'#2f55d4',
	'#0e9384',
	'#16a34a',
	'#65a30d',
	'#ca8a04',
	'#ea580c',
	'#dc2626',
	'#db2777',
	'#9333ea',
	'#6366f1',
	'#0891b2',
	'#64748b'
] as const;

export const CATEGORY_ICONS: IconName[] = [
	'home',
	'cart',
	'fork',
	'car',
	'shield',
	'smile',
	'repeat',
	'heart',
	'shirt',
	'gift',
	'plane',
	'briefcase',
	'coins',
	'percent',
	'trending',
	'undo',
	'wallet',
	'bank',
	'tag',
	'star',
	'more'
];

/** Sensible defaults, created once on the first start. */
export const DEFAULT_CATEGORIES: DefaultCategory[] = [
	{
		key: 'housing',
		kind: 'expense',
		color: '#2f55d4',
		icon: 'home',
		children: ['rent', 'utilities', 'electricity', 'internetPhone']
	},
	{
		key: 'food',
		kind: 'expense',
		color: '#16a34a',
		icon: 'cart',
		children: ['groceries', { key: 'eatingOut', icon: 'fork' }]
	},
	{
		key: 'mobility',
		kind: 'expense',
		color: '#0891b2',
		icon: 'car',
		children: ['fuel', 'publicTransport']
	},
	{ key: 'insurance', kind: 'expense', color: '#6366f1', icon: 'shield' },
	{ key: 'leisure', kind: 'expense', color: '#ea580c', icon: 'smile' },
	{ key: 'subscriptions', kind: 'expense', color: '#9333ea', icon: 'repeat' },
	{ key: 'health', kind: 'expense', color: '#dc2626', icon: 'heart' },
	{ key: 'clothing', kind: 'expense', color: '#db2777', icon: 'shirt' },
	{ key: 'gifts', kind: 'expense', color: '#ca8a04', icon: 'gift' },
	{ key: 'holidays', kind: 'expense', color: '#0e9384', icon: 'plane' },
	{ key: 'other', kind: 'expense', color: '#64748b', icon: 'more' },
	{ key: 'salary', kind: 'income', color: '#16a34a', icon: 'briefcase' },
	{ key: 'sideIncome', kind: 'income', color: '#65a30d', icon: 'coins' },
	{ key: 'interest', kind: 'income', color: '#0e9384', icon: 'percent' },
	{ key: 'dividends', kind: 'income', color: '#0891b2', icon: 'trending' },
	{ key: 'refunds', kind: 'income', color: '#64748b', icon: 'undo' },
	{ key: 'correction', kind: 'system', color: '#64748b', icon: 'settings' }
];

export interface CategoryNode<T> {
	category: T;
	children: T[];
}

/** Builds the two-level tree: parents in order, each with its children in order. */
export function categoryTree<
	T extends { id: string; parentId: string | null; sortOrder: number; name: string }
>(categories: readonly T[]): CategoryNode<T>[] {
	const order = (a: T, b: T) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'de');
	const ids = new Set(categories.map((category) => category.id));
	return categories
		.filter((category) => category.parentId === null || !ids.has(category.parentId))
		.sort(order)
		.map((category) => ({
			category,
			children: categories.filter((child) => child.parentId === category.id).sort(order)
		}));
}

/** "Wohnen › Miete" for a child, "Wohnen" for a parent. */
export function categoryPath<T extends { id: string; parentId: string | null; name: string }>(
	category: T,
	all: readonly T[]
): string {
	const parent = category.parentId ? all.find((c) => c.id === category.parentId) : undefined;
	return parent ? `${parent.name} › ${category.name}` : category.name;
}
