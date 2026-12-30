import { describe, expect, it } from 'vitest';
import {
	budgetChoice,
	HOME_BLOCKS,
	homeBlocks,
	homeBudgets,
	homeSections
} from '../../../src/lib/domain/home-layout.ts';

const usual = { order: [...HOME_BLOCKS], hidden: [] };

describe('parts of the overview', () => {
	it('usual order: the two tiles share a row', () => {
		expect(homeSections(usual)).toEqual([
			{ kind: 'block', id: 'budgets' },
			{ kind: 'tiles', blocks: ['month', 'depot'] },
			{ kind: 'block', id: 'recent' },
			{ kind: 'block', id: 'upcoming' }
		]);
	});

	it('keeps the saved order and leaves out hidden parts', () => {
		const layout = {
			order: ['depot', 'recent', 'month', 'upcoming', 'budgets'],
			hidden: ['upcoming']
		};
		expect(homeSections(layout)).toEqual([
			{ kind: 'tiles', blocks: ['depot'] },
			{ kind: 'block', id: 'recent' },
			{ kind: 'tiles', blocks: ['month'] },
			{ kind: 'block', id: 'budgets' }
		]);
	});

	it('tiles come together when the part between them is hidden', () => {
		expect(homeSections({ order: ['month', 'recent', 'depot'], hidden: ['recent'] })[0]).toEqual({
			kind: 'tiles',
			blocks: ['month', 'depot']
		});
	});

	it('drops unknown and repeated names, new parts come last and are visible', () => {
		expect(homeBlocks({ order: ['recent', 'gibtsnicht', 'recent'], hidden: ['recent'] })).toEqual([
			{ id: 'recent', visible: false },
			{ id: 'budgets', visible: true },
			{ id: 'month', visible: true },
			{ id: 'depot', visible: true },
			{ id: 'upcoming', visible: true }
		]);
	});

	it('everything can be hidden', () => {
		expect(homeSections({ order: [], hidden: [...HOME_BLOCKS] })).toEqual([]);
	});
});

describe('budgets on the overview', () => {
	const budgets = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id }));
	const ids = (list: { id: string }[]) => list.map((entry) => entry.id).join('');

	it('shows the first five until some are chosen', () => {
		expect(ids(homeBudgets(budgets, null))).toBe('abcde');
	});

	it('shows exactly the chosen ones, deleted budgets are ignored', () => {
		expect(ids(homeBudgets(budgets, ['f', 'b', 'weg']))).toBe('bf');
		expect(homeBudgets(budgets, [])).toEqual([]);
	});

	it('stays automatic when the choice is what the app shows anyway', () => {
		expect(budgetChoice(budgets, ['e', 'd', 'c', 'b', 'a'])).toBeNull();
		expect(budgetChoice(budgets, ['a', 'b'])).toEqual(['a', 'b']);
		expect(budgetChoice(budgets, [])).toEqual([]);
		// no budgets yet: later ones appear by themselves
		expect(budgetChoice([], [])).toBeNull();
	});
});
