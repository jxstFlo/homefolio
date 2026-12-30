import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { categories } from '../../../src/lib/db/schema.ts';
import { inLanguage } from '../../../src/lib/server/language.ts';
import { setSetting } from '../../../src/lib/server/settings.ts';
import {
	adjustmentCategory,
	createCategory,
	interestCategory,
	listCategories,
	markDefaultCategories,
	seedDefaultCategories,
	updateCategory
} from '../../../src/lib/server/services/categories.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
beforeEach(() => {
	test = createTestDb();
	seedDefaultCategories(test.db);
});
afterEach(() => test.cleanup());

const english = <T>(task: () => T) => inLanguage('en', task);
const german = <T>(task: () => T) => inLanguage('de', task);
const names = () => listCategories(test.db, { includeArchived: true }).map((c) => c.name);
const byName = (name: string) => listCategories(test.db).find((c) => c.name === name)!;
const row = (id: string) => test.db.select().from(categories).where(eq(categories.id, id)).get()!;
const inputOf = ({ name, kind, parentId, color, icon }: ReturnType<typeof byName>) => ({
	name,
	kind: kind as 'expense' | 'income',
	parentId,
	color,
	icon
});

/** The database as it was before the app spoke English. */
function forgetKeys() {
	test.db.update(categories).set({ defaultKey: null }).run();
	setSetting(test.db, 'default_categories_marked', false);
}

describe('default categories in both languages', () => {
	it('show the name in the language of the app, stored stays the German one', () => {
		const food = german(() => byName('Lebensmittel'));
		expect(english(() => names())).toContain('Food');
		expect(english(() => names())).not.toContain('Lebensmittel');
		expect(row(food.id).name).toBe('Lebensmittel');
	});

	it('saving the form unchanged keeps the category of the app, renaming makes it the own one', () => {
		const food = english(() => byName('Food'));
		english(() => updateCategory(test.db, food.id, { ...inputOf(food), color: '#111111' }));
		expect(row(food.id)).toMatchObject({
			name: 'Lebensmittel',
			defaultKey: 'food',
			color: '#111111'
		});
		english(() => updateCategory(test.db, food.id, { ...inputOf(food), name: 'Eating' }));
		expect(row(food.id)).toMatchObject({ name: 'Eating', defaultKey: null });
		expect(german(names)).toContain('Eating');
	});

	it('interest and corrections are found whatever the language is', () => {
		expect(english(() => interestCategory(test.db))?.name).toBe('Interest');
		expect(german(() => interestCategory(test.db))?.name).toBe('Zinsen');
		expect(english(() => adjustmentCategory(test.db)).name).toBe('Correction');
		expect(test.db.select().from(categories).all()).toHaveLength(25);
	});

	it('an own category keeps its name, also when it is the same word', () => {
		const id = createCategory(test.db, {
			name: 'Urlaub',
			kind: 'expense',
			parentId: null,
			color: '#111111',
			icon: 'plane'
		});
		expect(
			english(names)
				.filter((name) => ['Urlaub', 'Holidays'].includes(name))
				.sort()
		).toEqual(['Holidays', 'Urlaub']);
		expect(row(id).defaultKey).toBeNull();
	});
});

describe('marking the default categories of an older database', () => {
	it('finds all of them, and only once', () => {
		forgetKeys();
		expect(markDefaultCategories(test.db)).toBe(25);
		expect(english(names)).toContain('Restaurants & delivery');
		test.db.update(categories).set({ defaultKey: null }).run();
		expect(markDefaultCategories(test.db)).toBe(0);
	});

	it('leaves renamed and own categories alone', () => {
		const travel = german(() => byName('Urlaub'));
		const housing = german(() => byName('Wohnen'));
		const input = { ...inputOf(travel), name: 'Urlaub' };
		german(() => updateCategory(test.db, travel.id, { ...input, name: 'Reisen' }));
		german(() => updateCategory(test.db, housing.id, { ...inputOf(housing), name: 'Zuhause' }));
		const own = createCategory(test.db, input);
		// made later by hand, even at the same place of the list
		test.db
			.update(categories)
			.set({ id: `ffff${own.slice(4)}`, sortOrder: travel.sortOrder })
			.where(eq(categories.id, own))
			.run();
		forgetKeys();
		markDefaultCategories(test.db);
		const shown = english(names);
		expect(shown).toContain('Reisen');
		expect(shown).toContain('Urlaub');
		expect(shown).toContain('Zuhause');
		expect(shown).not.toContain('Holidays');
		// the subcategories of the renamed one are still the ones of the app
		expect(shown).toContain('Rent');
	});
});
