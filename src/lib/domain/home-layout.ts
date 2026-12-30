import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
import { t } from '#lib/i18n/home/index.ts';

// The overview: which parts it shows, in which order, and which budgets appear as rings.

/** Parts below the net worth that can be moved and hidden, in their usual order. */
export const HOME_BLOCKS = ['budgets', 'month', 'depot', 'recent', 'upcoming'] as const;
export type HomeBlock = (typeof HOME_BLOCKS)[number];

export const HOME_BLOCK_LABELS: Record<HomeBlock, string> = {
	get budgets() {
		return navigationTexts.budgets;
	},
	get month() {
		return t.monthExpenses;
	},
	get depot() {
		return navigationTexts.portfolio;
	},
	get recent() {
		return t.recent;
	},
	get upcoming() {
		return t.upcoming;
	}
};

export interface HomeLayout {
	order: string[];
	hidden: string[];
}

/** So many budgets are shown as long as none have been chosen. */
export const DEFAULT_BUDGET_COUNT = 5;

/** Small tiles: two of them share a row. */
const TILES: readonly HomeBlock[] = ['month', 'depot'];

const isBlock = (value: string): value is HomeBlock =>
	(HOME_BLOCKS as readonly string[]).includes(value);

/**
 * All parts in the saved order. Unknown names are dropped; parts that did not exist when the
 * order was saved come last and are visible.
 */
export function homeBlocks(layout: HomeLayout): { id: HomeBlock; visible: boolean }[] {
	const order = [...new Set([...layout.order.filter(isBlock), ...HOME_BLOCKS])];
	return order.map((id) => ({ id, visible: !layout.hidden.includes(id) }));
}

export type HomeSection = { kind: 'tiles'; blocks: HomeBlock[] } | { kind: 'block'; id: HomeBlock };

/** What the page shows: neighbouring tiles form one row, everything else is its own section. */
export function homeSections(layout: HomeLayout): HomeSection[] {
	const sections: HomeSection[] = [];
	for (const { id, visible } of homeBlocks(layout)) {
		if (!visible) continue;
		if (!TILES.includes(id)) {
			sections.push({ kind: 'block', id });
			continue;
		}
		const last = sections.at(-1);
		if (last?.kind === 'tiles') last.blocks.push(id);
		else sections.push({ kind: 'tiles', blocks: [id] });
	}
	return sections;
}

/** The budgets on the overview: the chosen ones, or the first few while nothing is chosen (null). */
export function homeBudgets<T extends { id: string }>(
	budgets: readonly T[],
	chosen: readonly string[] | null
): T[] {
	if (chosen === null) return budgets.slice(0, DEFAULT_BUDGET_COUNT);
	return budgets.filter((budget) => chosen.includes(budget.id));
}

/** What to save: null (automatic) when the choice is just what the app would show anyway. */
export function budgetChoice(
	budgets: readonly { id: string }[],
	chosen: readonly string[]
): string[] | null {
	const automatic = homeBudgets(budgets, null).map((budget) => budget.id);
	const same = automatic.length === chosen.length && automatic.every((id) => chosen.includes(id));
	return same ? null : [...chosen];
}
