import { describe, expect, it } from 'vitest';
import { balance, groupByBank, reconcileDifference } from '../../../src/lib/domain/accounts.ts';
import {
	categoryPath,
	categoryTree,
	DEFAULT_CATEGORIES,
	storedName
} from '../../../src/lib/domain/categories.ts';
import { groupByDay, signedAmount, validateSplits } from '../../../src/lib/domain/transactions.ts';
import { cents } from '../../../src/lib/money/index.ts';

describe('balance', () => {
	it('is opening balance plus all bookings', () => {
		// 1.000,00 € − 49,90 € − 720,00 € + 2.500,00 € = 2.730,10 €
		expect(balance(cents(100_000), [cents(-4_990), cents(-72_000), cents(250_000)])).toBe(273_010);
		expect(balance(cents(100_000), [])).toBe(100_000);
	});

	it('can go negative (credit card, overdraft)', () => {
		expect(balance(cents(0), [cents(-12_345)])).toBe(-12_345);
	});
});

describe('reconcileDifference', () => {
	it('is what must be booked to reach the real balance', () => {
		// app says 1.250,00 €, the bank says 1.237,50 € → correction −12,50 €
		expect(reconcileDifference(cents(123_750), cents(125_000))).toBe(-1_250);
		// app says 1.250,00 €, the bank says 1.300,00 € → correction +50,00 €
		expect(reconcileDifference(cents(130_000), cents(125_000))).toBe(5_000);
		expect(reconcileDifference(cents(125_000), cents(125_000))).toBe(0);
	});
});

describe('groupByBank', () => {
	const banks = [
		{ id: 'b1', name: 'Sparkasse' },
		{ id: 'b2', name: 'ING' }
	];
	const account = (id: string, bankId: string | null, value: number, include = true) => ({
		id,
		bankId,
		valueCents: cents(value),
		includeInNetWorth: include
	});

	it('groups accounts by bank with totals; accounts without a bank come last', () => {
		const result = groupByBank(banks, [
			account('giro', 'b1', 120_000),
			account('tagesgeld', 'b2', 500_000),
			account('karte', 'b1', -30_000),
			account('bar', null, 5_000)
		]);
		expect(result.groups.map((g) => g.bank?.name ?? null)).toEqual(['Sparkasse', 'ING', null]);
		// Sparkasse: 1.200,00 € − 300,00 € = 900,00 €
		expect(result.groups[0].totalCents).toBe(90_000);
		expect(result.groups[1].totalCents).toBe(500_000);
		expect(result.groups[2].totalCents).toBe(5_000);
		// 900 + 5.000 + 50 = 5.950,00 €
		expect(result.netWorthCents).toBe(595_000);
	});

	it('leaves out accounts that do not count towards the net worth', () => {
		const result = groupByBank(banks, [
			account('giro', 'b1', 100_000),
			account('kind', 'b1', 40_000, false)
		]);
		expect(result.groups[0].accounts).toHaveLength(2);
		expect(result.groups[0].totalCents).toBe(100_000);
		expect(result.netWorthCents).toBe(100_000);
		expect(result.groups).toHaveLength(2);
	});
});

describe('signedAmount', () => {
	it('stores expenses and outgoing transfers negative, income positive', () => {
		expect(signedAmount('expense', cents(350))).toBe(-350);
		expect(signedAmount('income', cents(350))).toBe(350);
		expect(signedAmount('transfer', cents(350))).toBe(-350);
		expect(Object.is(signedAmount('expense', cents(0)), 0)).toBe(true);
	});
});

describe('validateSplits', () => {
	it('accepts parts that add up to the total', () => {
		// supermarket 54,30 € = 41,80 € groceries + 12,50 € drugstore
		expect(
			validateSplits(cents(5_430), [
				{ categoryId: 'a', amountCents: cents(4_180) },
				{ categoryId: 'b', amountCents: cents(1_250) }
			])
		).toBeNull();
	});

	it('rejects parts that do not add up', () => {
		expect(
			validateSplits(cents(5_430), [
				{ categoryId: 'a', amountCents: cents(4_180) },
				{ categoryId: 'b', amountCents: cents(1_200) }
			])
		).toMatch(/Gesamtbetrag/);
	});

	it('needs at least two positive parts', () => {
		expect(validateSplits(cents(100), [{ categoryId: 'a', amountCents: cents(100) }])).toMatch(
			/zwei/
		);
		expect(
			validateSplits(cents(100), [
				{ categoryId: 'a', amountCents: cents(100) },
				{ categoryId: 'b', amountCents: cents(0) }
			])
		).toMatch(/größer als 0/);
	});
});

describe('groupByDay', () => {
	it('groups by day and sums income and expenses, ignoring transfers and corrections', () => {
		const rows = [
			{ date: '2026-11-14', amountCents: cents(-4_990), type: 'expense' as const },
			{ date: '2026-11-14', amountCents: cents(-350), type: 'expense' as const },
			{ date: '2026-11-14', amountCents: cents(-50_000), type: 'transfer' as const },
			{ date: '2026-11-13', amountCents: cents(250_000), type: 'income' as const },
			{ date: '2026-11-13', amountCents: cents(-1_250), type: 'adjustment' as const }
		];
		const groups = groupByDay(rows);
		expect(groups.map((g) => g.date)).toEqual(['2026-11-14', '2026-11-13']);
		// −49,90 − 3,50 = −53,40 €
		expect(groups[0].sumCents).toBe(-5_340);
		expect(groups[0].rows).toHaveLength(3);
		expect(groups[1].sumCents).toBe(250_000);
	});

	it('handles an empty list', () => {
		expect(groupByDay([])).toEqual([]);
	});
});

describe('categories', () => {
	const list = [
		{ id: '1', parentId: null, name: 'Wohnen', sortOrder: 0 },
		{ id: '2', parentId: '1', name: 'Miete', sortOrder: 1 },
		{ id: '3', parentId: '1', name: 'Strom', sortOrder: 0 },
		{ id: '4', parentId: null, name: 'Abos', sortOrder: 1 }
	];

	it('builds a two-level tree in order', () => {
		const tree = categoryTree(list);
		expect(tree.map((n) => n.category.name)).toEqual(['Wohnen', 'Abos']);
		expect(tree[0].children.map((c) => c.name)).toEqual(['Strom', 'Miete']);
	});

	it('names children with their parent', () => {
		expect(categoryPath(list[1], list)).toBe('Wohnen › Miete');
		expect(categoryPath(list[0], list)).toBe('Wohnen');
	});

	it('ships the default categories from the spec', () => {
		const names = DEFAULT_CATEGORIES.map((c) => storedName(c.key));
		for (const name of [
			'Wohnen',
			'Lebensmittel',
			'Mobilität',
			'Versicherungen',
			'Freizeit',
			'Abos',
			'Gesundheit',
			'Kleidung',
			'Geschenke',
			'Urlaub',
			'Sonstiges',
			'Gehalt',
			'Nebeneinkünfte',
			'Zinsen',
			'Dividenden',
			'Erstattungen',
			'Korrektur'
		]) {
			expect(names).toContain(name);
		}
	});
});
