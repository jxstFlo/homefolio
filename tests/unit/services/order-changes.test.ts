// Changing standing orders and savings plans.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cents, priceE4, units } from '../../../src/lib/money/index.ts';
import { createAccount } from '../../../src/lib/server/services/accounts.ts';
import { listPending, resolvePending } from '../../../src/lib/server/services/pending.ts';
import {
	createSecurity,
	listTrades,
	setPrice
} from '../../../src/lib/server/services/portfolio.ts';
import {
	createRecurring,
	getRecurring,
	runRecurring,
	updateRecurring,
	type RecurringInput
} from '../../../src/lib/server/services/recurring.ts';
import {
	createSavingsPlan,
	getSavingsPlan,
	runSavingsPlans,
	updateSavingsPlan,
	type SavingsPlanInput
} from '../../../src/lib/server/services/savings-plans.ts';
import { listTransactions } from '../../../src/lib/server/services/transactions.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
beforeEach(() => {
	test = createTestDb();
});
afterEach(() => test.cleanup());

const TODAY = '2026-12-20';
const account = (type: string, opening = 0, openingDate = '2026-01-01') =>
	createAccount(test.db, {
		name: type,
		bankId: null,
		type: type as 'checking',
		openingBalanceCents: cents(opening),
		openingDate,
		includeInNetWorth: true
	});
const security = (kind: 'etf' | 'stock' | 'crypto' = 'etf', currency = 'EUR') =>
	createSecurity(test.db, {
		name: `Test ${kind} ${currency}`,
		isin: null,
		symbol: 'TST',
		kind,
		currency,
		priceFetch: true
	});
const euro = (value: number) => priceE4(Math.round(value * 10_000));

describe('changing standing orders and savings plans', () => {
	const order = (accountId: string, extra: Partial<RecurringInput> = {}): RecurringInput => ({
		name: 'Miete',
		type: 'expense',
		accountId,
		toAccountId: null,
		amountCents: cents(5_000),
		categoryId: null,
		payee: null,
		interval: 'monthly',
		dayOfMonth: 1,
		startDate: '2026-05-01',
		endDate: null,
		isSubscription: false,
		cancelByDate: null,
		active: true,
		...extra
	});
	const dates = () =>
		listTransactions(test.db)
			.rows.map((row) => row.date)
			.sort();

	it('a paused order goes on with the next date, the pause is not booked', () => {
		const giro = account('checking');
		const id = createRecurring(test.db, order(giro));
		runRecurring(test.db, '2026-07-10', true);
		updateRecurring(test.db, id, order(giro, { active: false }), '2026-07-10');
		runRecurring(test.db, '2026-12-19', true);
		updateRecurring(test.db, id, order(giro), TODAY);
		expect(getRecurring(test.db, id)?.nextDueDate).toBe('2027-01-01');
		runRecurring(test.db, TODAY, true);
		expect(dates()).toEqual(['2026-05-01', '2026-06-01', '2026-07-01']);
	});

	it('the same for a savings plan', () => {
		const [depot, etf] = [account('brokerage'), security()];
		setPrice(test.db, etf, '2026-01-02', euro(10), 'manual');
		const plan = (extra: Partial<SavingsPlanInput> = {}): SavingsPlanInput => ({
			accountId: depot,
			securityId: etf,
			amountCents: cents(5_000),
			interval: 'monthly',
			dayOfMonth: 1,
			startDate: '2026-06-01',
			endDate: null,
			fundingAccountId: null,
			active: true,
			...extra
		});
		const id = createSavingsPlan(test.db, plan());
		runSavingsPlans(test.db, '2026-07-10', true);
		updateSavingsPlan(test.db, id, plan({ active: false }), '2026-07-10');
		updateSavingsPlan(test.db, id, plan(), TODAY);
		expect(runSavingsPlans(test.db, TODAY, true).executed).toBe(0);
		expect(getSavingsPlan(test.db, id)?.nextDueDate).toBe('2027-01-01');
	});

	it('an order that was never paused still catches up on missed days', () => {
		const giro = account('checking');
		const id = createRecurring(test.db, order(giro));
		updateRecurring(test.db, id, order(giro, { amountCents: cents(6_000) }), '2026-07-10');
		expect(runRecurring(test.db, '2026-07-10', true).booked).toBe(3);
	});

	it('moving the day from the 1st to the 15th does not book the month twice', () => {
		const giro = account('checking');
		const id = createRecurring(test.db, order(giro, { startDate: '2026-11-01' }));
		runRecurring(test.db, '2026-12-10', true);
		updateRecurring(
			test.db,
			id,
			order(giro, { startDate: '2026-11-01', dayOfMonth: 15 }),
			'2026-12-10'
		);
		runRecurring(test.db, '2027-01-20', true);
		expect(dates()).toEqual(['2026-11-01', '2026-12-01', '2027-01-15']);
	});

	it('a month that was not booked yet is booked on the new day', () => {
		const giro = account('checking');
		const id = createRecurring(test.db, order(giro, { startDate: '2026-11-20', dayOfMonth: 20 }));
		runRecurring(test.db, '2026-12-10', true);
		updateRecurring(
			test.db,
			id,
			order(giro, { startDate: '2026-11-20', dayOfMonth: 15 }),
			'2026-12-10'
		);
		runRecurring(test.db, '2026-12-31', true);
		expect(dates()).toEqual(['2026-11-20', '2026-12-15']);
	});
});

describe('a waiting booking shows the amount that is booked', () => {
	it('for a standing order and a savings plan', () => {
		const [giro, depot, etf] = [account('checking'), account('brokerage'), security()];
		setPrice(test.db, etf, '2026-01-02', euro(10), 'manual');
		const order: RecurringInput = {
			name: 'Strom',
			type: 'expense',
			accountId: giro,
			toAccountId: null,
			amountCents: cents(5_000),
			categoryId: null,
			payee: null,
			interval: 'monthly',
			dayOfMonth: 20,
			startDate: TODAY,
			endDate: null,
			isSubscription: false,
			cancelByDate: null,
			active: true
		};
		const plan: SavingsPlanInput = {
			accountId: depot,
			securityId: etf,
			amountCents: cents(5_000),
			interval: 'monthly',
			dayOfMonth: 20,
			startDate: TODAY,
			endDate: null,
			fundingAccountId: null,
			active: true
		};
		const orderId = createRecurring(test.db, order);
		const planId = createSavingsPlan(test.db, plan);
		runRecurring(test.db, TODAY, false);
		runSavingsPlans(test.db, TODAY, false);
		const changed = { amountCents: cents(7_000) };
		// a new amount applies from the day it is entered (see amount-changes.test.ts)
		updateRecurring(test.db, orderId, { ...order, ...changed }, '2026-12-21');
		updateSavingsPlan(test.db, planId, { ...plan, ...changed }, '2026-12-21');
		const pending = listPending(test.db);
		// due before the change: shown and booked with the 50 € of that day
		expect(pending.map((item) => item.amountCents)).toEqual([5_000, 5_000]);
		for (const item of pending) resolvePending(test.db, item.id, true);
		expect(listTransactions(test.db).rows[0]).toMatchObject({
			amountCents: -5_000,
			date: TODAY
		});
		expect(listTrades(test.db)[0]).toMatchObject({ amountCents: 5_000, quantity: units(5) });
	});
});
