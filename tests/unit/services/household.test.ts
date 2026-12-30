import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { categories, transactions } from '../../../src/lib/db/schema.ts';
import { uuidv7 } from '../../../src/lib/ids.ts';
import { cents } from '../../../src/lib/money/index.ts';
import {
	AccountError,
	cashBalances,
	createAccount,
	deleteAccount,
	deleteBank,
	listAccounts,
	reconcileAccount,
	setAccountArchived
} from '../../../src/lib/server/services/accounts.ts';
import {
	CategoryError,
	createCategory,
	listCategories,
	mergeCategories,
	seedDefaultCategories
} from '../../../src/lib/server/services/categories.ts';
import {
	createTransaction,
	deleteTransaction,
	getTransaction,
	listTransactions,
	mergePayees,
	payeeStats,
	payeeSuggestions,
	restoreTransaction,
	TransactionValidationError,
	updateTransaction
} from '../../../src/lib/server/services/transactions.ts';
import { createHousehold } from '../../fixtures/data.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
let h: ReturnType<typeof createHousehold>;
beforeEach(() => {
	test = createTestDb();
	h = createHousehold(test.db);
});
afterEach(() => test.cleanup());

const expense = (amount: number, extra: object = {}) => ({
	type: 'expense' as const,
	accountId: h.giro,
	date: '2026-11-14',
	amountCents: cents(amount),
	categoryId: h.category('Lebensmittel'),
	...extra
});

describe('default categories', () => {
	it('are created once', () => {
		expect(listCategories(test.db).length).toBeGreaterThan(17);
		expect(seedDefaultCategories(test.db)).toBe(0);
	});

	it('have children with the kind of their parent', () => {
		const all = listCategories(test.db);
		const miete = all.find((c) => c.name === 'Miete');
		const wohnen = all.find((c) => c.name === 'Wohnen');
		expect(miete?.parentId).toBe(wohnen?.id);
		expect(miete?.kind).toBe('expense');
	});
});

describe('balances', () => {
	it('start with the opening balance', () => {
		const balances = cashBalances(test.db);
		expect(balances.get(h.giro)).toBe(100_000);
		expect(balances.get(h.savings)).toBe(500_000);
	});

	it('follow the bookings', () => {
		createTransaction(test.db, expense(4_990));
		createTransaction(test.db, {
			type: 'income',
			accountId: h.giro,
			date: '2026-11-01',
			amountCents: cents(250_000),
			categoryId: h.category('Gehalt')
		});
		// 1.000,00 − 49,90 + 2.500,00 = 3.450,10 €
		expect(cashBalances(test.db).get(h.giro)).toBe(345_010);
	});

	it('can be calculated for a past day', () => {
		createTransaction(test.db, expense(4_990, { date: '2026-11-14' }));
		expect(cashBalances(test.db, '2026-11-13').get(h.giro)).toBe(100_000);
		expect(cashBalances(test.db, '2026-11-14').get(h.giro)).toBe(95_010);
		// before the account was opened there is nothing
		expect(cashBalances(test.db, '2025-12-31').get(h.giro)).toBe(0);
	});

	it('ignore deleted bookings', () => {
		const { id } = createTransaction(test.db, expense(4_990));
		deleteTransaction(test.db, id);
		expect(cashBalances(test.db).get(h.giro)).toBe(100_000);
		restoreTransaction(test.db, id);
		expect(cashBalances(test.db).get(h.giro)).toBe(95_010);
	});
});

describe('transfers', () => {
	it('move money between two accounts without changing the total', () => {
		const { id } = createTransaction(test.db, {
			type: 'transfer',
			accountId: h.giro,
			toAccountId: h.savings,
			date: '2026-11-14',
			amountCents: cents(20_000)
		});
		const balances = cashBalances(test.db);
		expect(balances.get(h.giro)).toBe(80_000);
		expect(balances.get(h.savings)).toBe(520_000);

		const rows = test.db.select().from(transactions).all();
		expect(rows).toHaveLength(2);
		expect(rows[0].transferGroupId).toBe(rows[1].transferGroupId);
		expect(getTransaction(test.db, id)?.toAccountId).toBe(h.savings);
	});

	it('are shown once in the overall list and on both accounts', () => {
		createTransaction(test.db, {
			type: 'transfer',
			accountId: h.giro,
			toAccountId: h.savings,
			date: '2026-11-14',
			amountCents: cents(20_000)
		});
		const all = listTransactions(test.db).rows;
		expect(all).toHaveLength(1);
		expect(all[0]).toMatchObject({
			amountCents: -20_000,
			accountName: 'Giro',
			counterAccountName: 'Tagesgeld'
		});
		const onSavings = listTransactions(test.db, { accountId: h.savings }).rows;
		expect(onSavings).toHaveLength(1);
		expect(onSavings[0]).toMatchObject({ amountCents: 20_000, counterAccountName: 'Giro' });
	});

	it('are loaded via either side and deleted together', () => {
		createTransaction(test.db, {
			type: 'transfer',
			accountId: h.giro,
			toAccountId: h.savings,
			date: '2026-11-14',
			amountCents: cents(20_000)
		});
		const incoming = test.db
			.select()
			.from(transactions)
			.all()
			.find((row) => row.amountCents > 0)!;
		const detail = getTransaction(test.db, incoming.id)!;
		expect(detail.accountId).toBe(h.giro);
		expect(detail.amountCents).toBe(20_000);
		deleteTransaction(test.db, incoming.id);
		expect(cashBalances(test.db).get(h.giro)).toBe(100_000);
		expect(cashBalances(test.db).get(h.savings)).toBe(500_000);
	});

	it('must go to a different account', () => {
		expect(() =>
			createTransaction(test.db, {
				type: 'transfer',
				accountId: h.giro,
				toAccountId: h.giro,
				date: '2026-11-14',
				amountCents: cents(100)
			})
		).toThrow(TransactionValidationError);
	});

	it('can be changed into an expense and back', () => {
		const { id } = createTransaction(test.db, {
			type: 'transfer',
			accountId: h.giro,
			toAccountId: h.savings,
			date: '2026-11-14',
			amountCents: cents(20_000)
		});
		updateTransaction(test.db, id, expense(20_000));
		expect(test.db.select().from(transactions).all()).toHaveLength(1);
		expect(cashBalances(test.db).get(h.savings)).toBe(500_000);

		updateTransaction(test.db, id, {
			type: 'transfer',
			accountId: h.giro,
			toAccountId: h.cash,
			date: '2026-11-14',
			amountCents: cents(3_000)
		});
		expect(cashBalances(test.db).get(h.giro)).toBe(97_000);
		expect(cashBalances(test.db).get(h.cash)).toBe(8_000);
	});
});

describe('createTransaction', () => {
	it('is idempotent for client-generated ids', () => {
		const id = uuidv7();
		expect(createTransaction(test.db, expense(350, { id })).created).toBe(true);
		expect(createTransaction(test.db, expense(350, { id })).created).toBe(false);
		expect(cashBalances(test.db).get(h.giro)).toBe(99_650);
	});

	it('rejects a category of the wrong kind', () => {
		try {
			createTransaction(test.db, expense(350, { categoryId: h.category('Gehalt') }));
			expect.unreachable();
		} catch (error) {
			expect((error as TransactionValidationError).errors.categoryId).toMatch(/Ausgaben-Kategorie/);
		}
	});

	it('rejects zero amounts and unknown accounts', () => {
		expect(() => createTransaction(test.db, expense(0))).toThrow(TransactionValidationError);
		expect(() => createTransaction(test.db, expense(100, { accountId: uuidv7() }))).toThrow(
			TransactionValidationError
		);
	});

	it('stores splits and tags', () => {
		const { id } = createTransaction(
			test.db,
			expense(5_430, {
				categoryId: null,
				payee: 'Supermarkt',
				tags: ['Urlaub', ' urlaub ', '#Wochenende'],
				splits: [
					{ categoryId: h.category('Lebensmittel'), amountCents: cents(4_180) },
					{ categoryId: h.category('Gesundheit'), amountCents: cents(1_250) }
				]
			})
		);
		const detail = getTransaction(test.db, id)!;
		expect(detail.categoryId).toBeNull();
		expect(detail.splits).toEqual([
			{ categoryId: h.category('Lebensmittel'), amountCents: 4_180 },
			{ categoryId: h.category('Gesundheit'), amountCents: 1_250 }
		]);
		expect(detail.tags).toEqual(['Urlaub', 'Wochenende']);
		const row = listTransactions(test.db).rows[0];
		expect(row.isSplit).toBe(true);
		expect(row.tags).toEqual(['Urlaub', 'Wochenende']);
	});

	it('rejects splits that do not add up', () => {
		expect(() =>
			createTransaction(
				test.db,
				expense(5_430, {
					splits: [
						{ categoryId: h.category('Lebensmittel'), amountCents: cents(4_000) },
						{ categoryId: h.category('Gesundheit'), amountCents: cents(1_000) }
					]
				})
			)
		).toThrow(/Teilbeträge/);
	});
});

describe('listTransactions', () => {
	beforeEach(() => {
		createTransaction(
			test.db,
			expense(4_990, { payee: 'Rewe', date: '2026-11-14', tags: ['Party'] })
		);
		createTransaction(
			test.db,
			expense(1_299, {
				payee: 'Netflix',
				date: '2026-11-10',
				categoryId: h.category('Abos'),
				note: '100%_Test'
			})
		);
		createTransaction(
			test.db,
			expense(72_000, { payee: 'Vermieter', date: '2026-11-01', categoryId: h.category('Miete') })
		);
		createTransaction(test.db, {
			type: 'income',
			accountId: h.giro,
			date: '2026-10-31',
			amountCents: cents(250_000),
			categoryId: h.category('Gehalt'),
			payee: 'Arbeitgeber'
		});
		createTransaction(
			test.db,
			expense(600, { accountId: h.cash, payee: 'Bäcker', date: '2026-11-12' })
		);
	});

	const payees = (filters: Parameters<typeof listTransactions>[1]) =>
		listTransactions(test.db, filters).rows.map((row) => row.payee);

	it('lists newest first with category and account', () => {
		const { rows, hasMore } = listTransactions(test.db);
		expect(rows.map((r) => r.payee)).toEqual([
			'Rewe',
			'Bäcker',
			'Netflix',
			'Vermieter',
			'Arbeitgeber'
		]);
		expect(rows[0]).toMatchObject({
			categoryName: 'Lebensmittel',
			accountName: 'Giro',
			amountCents: -4_990
		});
		expect(hasMore).toBe(false);
	});

	it('pages', () => {
		const { rows, hasMore } = listTransactions(test.db, {}, 2);
		expect(rows).toHaveLength(2);
		expect(hasMore).toBe(true);
	});

	it('filters by account, type, period and amount', () => {
		expect(payees({ accountId: h.cash })).toEqual(['Bäcker']);
		expect(payees({ type: 'income' })).toEqual(['Arbeitgeber']);
		expect(payees({ from: '2026-11-10', to: '2026-11-12' })).toEqual(['Bäcker', 'Netflix']);
		expect(payees({ minCents: 5_000 })).toEqual(['Vermieter', 'Arbeitgeber']);
		expect(payees({ maxCents: 1_299 })).toEqual(['Bäcker', 'Netflix']);
	});

	it('filters by category including its children', () => {
		expect(payees({ categoryId: h.category('Wohnen') })).toEqual(['Vermieter']);
		expect(payees({ categoryId: h.category('Miete') })).toEqual(['Vermieter']);
	});

	it('finds split bookings by the category of a part', () => {
		createTransaction(
			test.db,
			expense(3_000, {
				payee: 'Drogerie',
				date: '2026-11-13',
				splits: [
					{ categoryId: h.category('Gesundheit'), amountCents: cents(2_000) },
					{ categoryId: h.category('Geschenke'), amountCents: cents(1_000) }
				]
			})
		);
		expect(payees({ categoryId: h.category('Geschenke') })).toEqual(['Drogerie']);
	});

	it('searches payee, note and category name, treating % and _ literally', () => {
		expect(payees({ q: 'rew' })).toEqual(['Rewe']);
		expect(payees({ q: 'Abos' })).toEqual(['Netflix']);
		expect(payees({ q: '100%_' })).toEqual(['Netflix']);
		expect(payees({ q: '%' })).toEqual(['Netflix']);
		expect(payees({ q: 'gibt es nicht' })).toEqual([]);
	});

	it('filters by tag', () => {
		expect(payees({ tag: 'party' })).toEqual(['Rewe']);
	});
});

describe('payeeSuggestions', () => {
	it('counts bookings per payee and remembers category and amount of the latest one', () => {
		createTransaction(test.db, expense(350, { payee: 'Café Sonne', date: '2026-11-01' }));
		createTransaction(
			test.db,
			expense(420, { payee: 'café sonne', date: '2026-11-10', categoryId: h.category('Freizeit') })
		);
		createTransaction(test.db, expense(999, { payee: 'Eiscafé', date: '2026-11-12' }));

		const stats = payeeStats(test.db);
		expect(stats).toHaveLength(2);
		expect(stats.find((s) => s.count === 2)).toMatchObject({
			payee: 'café sonne',
			count: 2,
			lastDate: '2026-11-10',
			type: 'expense',
			categoryId: h.category('Freizeit'),
			lastAmountCents: 420
		});

		// word start before "inside a word", then more bookings first
		expect(payeeSuggestions(test.db, 'caf').map((s) => s.payee)).toEqual(['café sonne', 'Eiscafé']);
		expect(payeeSuggestions(test.db, '')).toEqual([]);
	});

	it('example from the request: "M" → McDonald\'s (2) before Münzautomat (1)', () => {
		createTransaction(test.db, expense(250, { payee: 'Münzautomat', date: '2026-11-13' }));
		createTransaction(test.db, expense(849, { payee: "McDonald's", date: '2026-11-01' }));
		createTransaction(test.db, expense(849, { payee: "McDonald's", date: '2026-11-02' }));
		expect(payeeSuggestions(test.db, 'M').map((s) => s.payee)).toEqual([
			"McDonald's",
			'Münzautomat'
		]);
	});
});

describe('mergePayees', () => {
	it('"McDonalds" and "McDonald\'s" become one payee in every booking', () => {
		createTransaction(test.db, expense(849, { payee: "McDonald's", date: '2026-11-01' }));
		createTransaction(test.db, expense(799, { payee: 'McDonalds', date: '2026-11-02' }));
		createTransaction(test.db, expense(650, { payee: 'mcdonalds', date: '2026-11-03' }));
		createTransaction(test.db, expense(250, { payee: 'Münzautomat', date: '2026-11-04' }));
		expect(payeeStats(test.db)).toHaveLength(3); // "McDonalds" and "mcdonalds" count as one

		const changed = mergePayees(test.db, ['McDonalds', "McDonald's"], "McDonald's");
		expect(changed).toBe(2); // the two spellings without apostrophe

		const stats = payeeStats(test.db);
		expect(stats.map((s) => [s.payee, s.count])).toEqual([
			['Münzautomat', 1],
			["McDonald's", 3]
		]);
		// amounts and other bookings stay as they were
		const all = listTransactions(test.db).rows;
		expect(all.filter((t) => t.payee === "McDonald's").map((t) => t.amountCents)).toEqual([
			-650, -799, -849
		]);
		expect(all.find((t) => t.payee === 'Münzautomat')?.amountCents).toBe(-250);
	});

	it('needs a name to keep', () => {
		expect(() => mergePayees(test.db, ['A', 'B'], '  ')).toThrow(TransactionValidationError);
	});
});

describe('reconcileAccount', () => {
	it('books the difference as a correction that is neither income nor expense', () => {
		createTransaction(test.db, expense(4_990));
		// app: 950,10 € · bank app: 940,00 € → correction −10,10 €
		expect(reconcileAccount(test.db, h.giro, cents(94_000), '2026-11-14')).toBe(-1_010);
		expect(cashBalances(test.db).get(h.giro)).toBe(94_000);

		const correction = listTransactions(test.db, { type: 'adjustment' }).rows[0];
		expect(correction).toMatchObject({ amountCents: -1_010, categoryName: 'Korrektur' });
		const category = test.db
			.select()
			.from(categories)
			.all()
			.find((c) => c.name === 'Korrektur');
		expect(category?.kind).toBe('system');
	});

	it('books nothing when the balance already matches', () => {
		expect(reconcileAccount(test.db, h.giro, cents(100_000), '2026-11-14')).toBe(0);
		expect(listTransactions(test.db).rows).toHaveLength(0);
	});
});

describe('accounts and banks', () => {
	it('archived accounts are hidden from selections but keep their balance', () => {
		setAccountArchived(test.db, h.cash, true);
		expect(listAccounts(test.db).map((a) => a.name)).toEqual(['Giro', 'Tagesgeld']);
		expect(listAccounts(test.db, { includeArchived: true })).toHaveLength(3);
		expect(cashBalances(test.db).get(h.cash)).toBe(5_000);
	});

	it('accounts with bookings cannot be deleted', () => {
		createTransaction(test.db, expense(100));
		expect(() => deleteAccount(test.db, h.giro)).toThrow(AccountError);
		deleteAccount(test.db, h.cash);
		expect(listAccounts(test.db, { includeArchived: true })).toHaveLength(2);
	});

	it('banks with accounts cannot be deleted', () => {
		expect(() => deleteBank(test.db, h.bank)).toThrow(AccountError);
		const empty = createAccount(test.db, {
			name: 'Alt',
			bankId: null,
			type: 'cash',
			openingBalanceCents: cents(0),
			openingDate: '2026-01-01',
			includeInNetWorth: true
		});
		expect(empty).toBeTruthy();
	});
});

describe('mergeCategories', () => {
	it('moves bookings and splits to the target and removes the source', () => {
		const snacks = createCategory(test.db, {
			name: 'Snacks',
			kind: 'expense',
			parentId: null,
			color: '#16a34a',
			icon: 'cart'
		});
		createTransaction(test.db, expense(350, { categoryId: snacks, payee: 'Kiosk' }));
		createTransaction(
			test.db,
			expense(1_000, {
				payee: 'Tankstelle',
				splits: [
					{ categoryId: snacks, amountCents: cents(400) },
					{ categoryId: h.category('Mobilität'), amountCents: cents(600) }
				]
			})
		);

		mergeCategories(test.db, snacks, h.category('Lebensmittel'));

		expect(listCategories(test.db).find((c) => c.id === snacks)).toBeUndefined();
		const rows = listTransactions(test.db, { categoryId: h.category('Lebensmittel') }).rows;
		expect(rows.map((r) => r.payee).sort()).toEqual(['Kiosk', 'Tankstelle']);
	});

	it('refuses to merge income into expense or a category into itself', () => {
		expect(() => mergeCategories(test.db, h.category('Gehalt'), h.category('Abos'))).toThrow(
			CategoryError
		);
		expect(() => mergeCategories(test.db, h.category('Abos'), h.category('Abos'))).toThrow(
			CategoryError
		);
	});
});
