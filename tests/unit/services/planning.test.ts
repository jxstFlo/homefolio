import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recurringJob } from '../../../src/jobs/recurring-run.ts';
import { cents } from '../../../src/lib/money/index.ts';
import { cashBalances } from '../../../src/lib/server/services/accounts.ts';
import {
	BudgetError,
	budgetOverview,
	createBudget,
	setBudgetOverride
} from '../../../src/lib/server/services/budgets.ts';
import { monthlyCategoryTotals } from '../../../src/lib/server/services/ledger.ts';
import {
	createRecurring,
	getRecurring,
	listPendingRecurring,
	resolvePendingRecurring,
	runRecurring,
	updateRecurring,
	upcomingRecurring,
	type RecurringInput
} from '../../../src/lib/server/services/recurring.ts';
import {
	bookTemplate,
	createTemplate,
	listTemplatesByUse,
	recordTemplateUse
} from '../../../src/lib/server/services/templates.ts';
import {
	createTransaction,
	listTransactions
} from '../../../src/lib/server/services/transactions.ts';
import { setSetting } from '../../../src/lib/server/settings.ts';
import { createHousehold } from '../../fixtures/data.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
let h: ReturnType<typeof createHousehold>;
beforeEach(() => {
	test = createTestDb();
	h = createHousehold(test.db);
});
afterEach(() => test.cleanup());

const rent = (extra: Partial<RecurringInput> = {}): RecurringInput => ({
	name: 'Miete',
	type: 'expense',
	accountId: h.giro,
	toAccountId: null,
	amountCents: cents(72_000),
	categoryId: h.category('Miete'),
	payee: 'Vermieter',
	interval: 'monthly',
	dayOfMonth: 1,
	startDate: '2026-11-01',
	endDate: null,
	isSubscription: false,
	cancelByDate: null,
	active: true,
	...extra
});

describe('standing orders', () => {
	it('are booked automatically on the due date', () => {
		const id = createRecurring(test.db, rent());
		expect(runRecurring(test.db, '2026-10-31', true)).toMatchObject({ booked: 0 });
		expect(runRecurring(test.db, '2026-11-01', true)).toMatchObject({ booked: 1 });

		const row = listTransactions(test.db).rows[0];
		expect(row).toMatchObject({
			date: '2026-11-01',
			amountCents: -72_000,
			payee: 'Vermieter',
			categoryName: 'Miete'
		});
		expect(getRecurring(test.db, id)?.nextDueDate).toBe('2026-12-01');
		expect(cashBalances(test.db).get(h.giro)).toBe(28_000);
	});

	it('never book the same date twice', () => {
		createRecurring(test.db, rent());
		runRecurring(test.db, '2026-11-01', true);
		expect(runRecurring(test.db, '2026-11-01', true).booked).toBe(0);
		expect(runRecurring(test.db, '2026-11-20', true).booked).toBe(0);
		expect(listTransactions(test.db).rows).toHaveLength(1);
	});

	it('catch up after the server was off for months', () => {
		createRecurring(test.db, rent());
		expect(runRecurring(test.db, '2027-01-15', true).booked).toBe(3);
		expect(listTransactions(test.db).rows.map((r) => r.date)).toEqual([
			'2027-01-01',
			'2026-12-01',
			'2026-11-01'
		]);
	});

	it('book transfers (savings rate) on both accounts', () => {
		createRecurring(
			test.db,
			rent({
				name: 'Sparrate',
				type: 'transfer',
				toAccountId: h.savings,
				amountCents: cents(20_000),
				categoryId: null,
				payee: null
			})
		);
		runRecurring(test.db, '2026-11-01', true);
		expect(cashBalances(test.db).get(h.giro)).toBe(80_000);
		expect(cashBalances(test.db).get(h.savings)).toBe(520_000);
	});

	it('wait for confirmation when automatic booking is off', () => {
		createRecurring(test.db, rent());
		expect(runRecurring(test.db, '2026-11-01', false)).toMatchObject({ booked: 0, pending: 1 });
		expect(listTransactions(test.db).rows).toHaveLength(0);

		const [pending] = listPendingRecurring(test.db);
		expect(pending).toMatchObject({ name: 'Miete', dueDate: '2026-11-01', amountCents: 72_000 });
		resolvePendingRecurring(test.db, pending.id, true);
		expect(listTransactions(test.db).rows).toHaveLength(1);
		expect(listPendingRecurring(test.db)).toHaveLength(0);
	});

	it('can be skipped instead of confirmed', () => {
		createRecurring(test.db, rent());
		runRecurring(test.db, '2026-11-01', false);
		resolvePendingRecurring(test.db, listPendingRecurring(test.db)[0].id, false);
		expect(listTransactions(test.db).rows).toHaveLength(0);
		expect(runRecurring(test.db, '2026-11-02', false).pending).toBe(0);
	});

	it('end after the end date', () => {
		const id = createRecurring(test.db, rent({ endDate: '2026-12-15' }));
		expect(runRecurring(test.db, '2027-03-01', true).booked).toBe(2);
		expect(getRecurring(test.db, id)?.active).toBe(false);
	});

	it('use the setting through the job and report the result', () => {
		createRecurring(test.db, rent());
		setSetting(test.db, 'recurring_auto_book', false);
		expect(recurringJob(test.db, '2026-11-01')).toBe('0 gebucht, 1 zur Bestätigung vorgemerkt');
	});

	it('do not re-book the past when the schedule is changed', () => {
		const id = createRecurring(test.db, rent());
		runRecurring(test.db, '2026-11-01', true);
		updateRecurring(test.db, id, rent({ dayOfMonth: 15, startDate: '2026-01-01' }), '2026-11-10');
		// November was booked on the 1st, so the new day counts from December on
		expect(getRecurring(test.db, id)?.nextDueDate).toBe('2026-12-15');
		// changing only the amount keeps the due date
		updateRecurring(
			test.db,
			id,
			rent({ dayOfMonth: 15, startDate: '2026-01-01', amountCents: cents(75_000) }),
			'2026-11-10'
		);
		expect(getRecurring(test.db, id)?.nextDueDate).toBe('2026-12-15');
	});

	it('lists what is due within the next days', () => {
		createRecurring(test.db, rent({ startDate: '2026-11-14', dayOfMonth: 18 }));
		createRecurring(test.db, rent({ name: 'Strom', startDate: '2026-11-14', dayOfMonth: 28 }));
		expect(upcomingRecurring(test.db, '2026-11-21').map((r) => r.name)).toEqual(['Miete']);
	});
});

describe('templates', () => {
	it('book a favourite with one tap', () => {
		const id = createTemplate(test.db, {
			name: 'Kaffee',
			type: 'expense',
			accountId: h.cash,
			categoryId: h.category('Freizeit'),
			amountCents: cents(350),
			payee: null
		});
		expect(bookTemplate(test.db, id, '2026-11-14')).toBeTruthy();
		expect(listTransactions(test.db).rows[0]).toMatchObject({
			payee: 'Kaffee',
			amountCents: -350,
			accountName: 'Bargeld'
		});
	});

	it('need an amount to be booked directly', () => {
		const id = createTemplate(test.db, {
			name: 'Tanken',
			type: 'expense',
			accountId: null,
			categoryId: h.category('Mobilität'),
			amountCents: null,
			payee: null
		});
		expect(bookTemplate(test.db, id, '2026-11-14')).toBeNull();
	});

	it('come in the booking form in the order of use: recent first, then frequent', () => {
		const make = (name: string) =>
			createTemplate(test.db, {
				name,
				type: 'expense',
				accountId: null,
				categoryId: null,
				amountCents: null,
				payee: null
			});
		const kaffee = make('Kaffee');
		const tanken = make('Tanken');
		make('Kino'); // never used
		const brot = make('Brot');
		recordTemplateUse(test.db, kaffee, new Date('2026-11-01T08:00:00Z'));
		recordTemplateUse(test.db, kaffee, new Date('2026-11-02T08:00:00Z'));
		recordTemplateUse(test.db, tanken, new Date('2026-11-10T08:00:00Z'));
		recordTemplateUse(test.db, brot, new Date('2026-11-02T08:00:00Z'));
		recordTemplateUse(test.db, brot, new Date('2026-11-02T08:00:00Z'));
		recordTemplateUse(test.db, brot, new Date('2026-11-02T08:00:00Z'));

		const order = listTemplatesByUse(test.db);
		// Tanken: used last · Brot and Kaffee on the same day: Brot used 3×, Kaffee 2× · Kino unused
		expect(order.map((t) => t.name)).toEqual(['Tanken', 'Brot', 'Kaffee', 'Kino']);
		expect(order[1]).toMatchObject({ useCount: 3, lastUsedAt: '2026-11-02T08:00:00.000Z' });
	});
});

describe('monthlyCategoryTotals', () => {
	it('sums by month and category, counts split parts separately, ignores transfers', () => {
		const spend = (date: string, amount: number, category: string) =>
			createTransaction(test.db, {
				type: 'expense',
				accountId: h.giro,
				date,
				amountCents: cents(amount),
				categoryId: h.category(category)
			});
		spend('2026-11-03', 4_000, 'Lebensmittel');
		spend('2026-11-20', 6_000, 'Lebensmittel');
		spend('2026-10-20', 1_000, 'Lebensmittel');
		createTransaction(test.db, {
			type: 'expense',
			accountId: h.giro,
			date: '2026-11-05',
			amountCents: cents(3_000),
			splits: [
				{ categoryId: h.category('Lebensmittel'), amountCents: cents(2_000) },
				{ categoryId: h.category('Gesundheit'), amountCents: cents(1_000) }
			]
		});
		createTransaction(test.db, {
			type: 'transfer',
			accountId: h.giro,
			toAccountId: h.savings,
			date: '2026-11-06',
			amountCents: cents(50_000)
		});
		createTransaction(test.db, {
			type: 'income',
			accountId: h.giro,
			date: '2026-11-01',
			amountCents: cents(250_000),
			categoryId: h.category('Gehalt')
		});

		const november = monthlyCategoryTotals(test.db, '2026-11-01', '2026-11-30');
		const total = (category: string) =>
			november.find((row) => row.categoryId === h.category(category))?.totalCents;
		// 40 + 60 + 20 (split part) = 120,00 €
		expect(total('Lebensmittel')).toBe(-12_000);
		expect(total('Gesundheit')).toBe(-1_000);
		expect(total('Gehalt')).toBe(250_000);
		expect(november).toHaveLength(3);
	});
});

describe('budgets', () => {
	const spend = (date: string, amount: number, category: string) =>
		createTransaction(test.db, {
			type: 'expense',
			accountId: h.giro,
			date,
			amountCents: cents(amount),
			categoryId: h.category(category)
		});

	it('show spending of the month including sub-categories', () => {
		createBudget(
			test.db,
			{ categoryId: h.category('Wohnen'), amountCents: cents(100_000), rollover: false },
			'2026-11'
		);
		spend('2026-11-01', 72_000, 'Miete');
		spend('2026-11-10', 8_500, 'Strom');
		spend('2026-10-01', 72_000, 'Miete');

		const [status] = budgetOverview(test.db, '2026-11', '2026-11-14');
		// 720 + 85 = 805 € of 1.000 € → 80,5 % → warning
		expect(status).toMatchObject({
			categoryName: 'Wohnen',
			spentCents: 80_500,
			availableCents: 100_000,
			remainingCents: 19_500,
			usedBp: 8_050,
			level: 'warn'
		});
	});

	it('use the exception of a single month', () => {
		const id = createBudget(
			test.db,
			{ categoryId: h.category('Urlaub'), amountCents: cents(10_000), rollover: false },
			'2026-11'
		);
		setBudgetOverride(test.db, id, '2026-12', cents(80_000));
		expect(budgetOverview(test.db, '2026-12', '2026-11-14')[0]).toMatchObject({
			budgetCents: 80_000,
			overridden: true
		});
		expect(budgetOverview(test.db, '2026-11', '2026-11-14')[0]).toMatchObject({
			budgetCents: 10_000,
			overridden: false
		});
		setBudgetOverride(test.db, id, '2026-12', null);
		expect(budgetOverview(test.db, '2026-12', '2026-11-14')[0].budgetCents).toBe(10_000);
	});

	it('carry the rest over when switched on', () => {
		createBudget(
			test.db,
			{ categoryId: h.category('Freizeit'), amountCents: cents(20_000), rollover: true },
			'2026-10'
		);
		spend('2026-10-10', 15_000, 'Freizeit');
		spend('2026-11-05', 3_000, 'Freizeit');
		// Oct rest 50 € → Nov available 250 €, spent 30 € → 220 € left
		expect(budgetOverview(test.db, '2026-11', '2026-11-14')[0]).toMatchObject({
			carryCents: 5_000,
			availableCents: 25_000,
			remainingCents: 22_000,
			level: 'ok'
		});
	});

	it('allow one budget per expense category', () => {
		createBudget(
			test.db,
			{ categoryId: h.category('Abos'), amountCents: cents(5_000), rollover: false },
			'2026-11'
		);
		expect(() =>
			createBudget(
				test.db,
				{ categoryId: h.category('Abos'), amountCents: cents(1), rollover: false },
				'2026-11'
			)
		).toThrow(BudgetError);
		expect(() =>
			createBudget(
				test.db,
				{ categoryId: h.category('Gehalt'), amountCents: cents(1), rollover: false },
				'2026-11'
			)
		).toThrow(BudgetError);
	});
});
