import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recurringJob } from '../../../src/jobs/recurring-run.ts';
import { addDays } from '../../../src/lib/dates.ts';
import { cents, priceE4 } from '../../../src/lib/money/index.ts';
import { configureAutomation } from '../../../src/lib/server/services/account-automation.ts';
import { cashBalances, createAccount } from '../../../src/lib/server/services/accounts.ts';
import { saveAmountChange } from '../../../src/lib/server/services/amount-changes.ts';
import { availableOnDays, upcomingDays } from '../../../src/lib/server/services/available.ts';
import { listPending, resolvePending } from '../../../src/lib/server/services/pending.ts';
import { createSecurity, setPrice } from '../../../src/lib/server/services/portfolio.ts';
import {
	createRecurring,
	type RecurringInput
} from '../../../src/lib/server/services/recurring.ts';
import { createSavingsPlan } from '../../../src/lib/server/services/savings-plans.ts';
import {
	createTransaction,
	deleteTransaction,
	type TransactionInput
} from '../../../src/lib/server/services/transactions.ts';
import { setSetting } from '../../../src/lib/server/settings.ts';
import { createHousehold } from '../../fixtures/data.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

const TODAY = '2026-12-24';

let test: TestDb;
let h: ReturnType<typeof createHousehold>;
beforeEach(() => {
	test = createTestDb();
	h = createHousehold(test.db); // Giro 1.000 €, Tagesgeld 5.000 €, Bargeld 50 €
});
afterEach(() => test.cleanup());

const book = (date: string, amount: number, extra: Partial<TransactionInput> = {}) =>
	createTransaction(test.db, {
		type: 'expense',
		accountId: h.giro,
		date,
		amountCents: cents(amount),
		...extra
	}).id;
const order = (extra: Partial<RecurringInput> = {}) =>
	createRecurring(test.db, {
		name: 'Miete',
		type: 'expense',
		accountId: h.giro,
		toAccountId: null,
		amountCents: cents(60_000),
		categoryId: null,
		payee: null,
		interval: 'monthly',
		dayOfMonth: 1,
		startDate: '2027-01-01',
		endDate: null,
		isSubscription: false,
		cancelByDate: null,
		active: true,
		...extra
	});
const account = (type: 'credit_card' | 'fixed_deposit' | 'brokerage' | 'loan', opening = 0) =>
	createAccount(test.db, {
		name: `Test ${type}`,
		bankId: h.bank,
		type,
		openingBalanceCents: cents(opening),
		openingDate: '2026-01-01',
		includeInNetWorth: true
	});
/** `[day, available]` for every upcoming day, the next one first. */
const upcoming = (accountId: string | null = h.giro, today = TODAY) =>
	upcomingDays(test.db, accountId, today)
		.map((group) => [group.date, group.availableCents])
		.reverse();

describe('past days', () => {
	it('shows the balance at the end of the day for one account', () => {
		book('2026-12-20', 10_000);
		book('2026-12-22', 2_500);
		book('2026-12-22', 500, { type: 'income' });
		const { word, availableOn } = availableOnDays(test.db, h.giro, [
			'2026-12-19',
			'2026-12-20',
			'2026-12-22'
		]);
		expect(word).toBe('verfügbar');
		// 1.000 €; − 100 € = 900 €; − 25 € + 5 € = 880 €
		expect(availableOn).toEqual({
			'2026-12-19': 100_000,
			'2026-12-20': 90_000,
			'2026-12-22': 88_000
		});
	});

	it('matches the balance of the account on every day', () => {
		book('2025-12-30', 700); // before the opening date
		book('2026-12-20', 10_000);
		book('2026-12-28', 4_000);
		deleteTransaction(test.db, book('2026-12-20', 99_900));
		const days = ['2025-12-29', '2025-12-30', '2026-01-01', '2026-12-20', TODAY];
		const { availableOn } = availableOnDays(test.db, h.giro, days);
		for (const day of days)
			expect(availableOn[day], day).toBe(cashBalances(test.db, day).get(h.giro));
	});

	it('adds up everyday money over all accounts, transfers inside it change nothing', () => {
		const card = account('credit_card');
		const fixed = account('fixed_deposit', 1_000_000);
		account('brokerage', 77_700);
		account('loan', -500_000);
		book('2026-12-20', 30_000, { type: 'transfer', toAccountId: h.savings });
		book('2026-12-21', 2_000, { accountId: card });
		book('2026-12-22', 50_000, { type: 'transfer', toAccountId: fixed });
		const { word, availableOn } = availableOnDays(test.db, null, [
			'2026-12-20',
			'2026-12-21',
			'2026-12-22'
		]);
		expect(word).toBe('verfügbar');
		// 1.000 + 5.000 + 50 = 6.050 €; card − 20 €; 500 € into the fixed deposit
		expect(availableOn).toEqual({
			'2026-12-20': 605_000,
			'2026-12-21': 603_000,
			'2026-12-22': 553_000
		});
	});

	it('shows no amount for a depot or a loan', () => {
		expect(availableOnDays(test.db, account('brokerage'), [TODAY]).word).toBeNull();
		expect(availableOnDays(test.db, account('loan'), [TODAY]).availableOn).toEqual({});
	});
});

describe('days to come', () => {
	it('counts later bookings, standing orders and a new price from its day on', () => {
		book('2026-12-28', 5_000);
		const gym = order({
			name: 'Fitness',
			amountCents: cents(2_000),
			interval: 'weekly',
			dayOfMonth: null,
			startDate: '2026-12-30'
		});
		saveAmountChange(
			test.db,
			{ recurringId: gym },
			{ validFrom: '2027-01-10', amountCents: cents(2_500) }
		);
		order();
		order({ name: 'Pause', active: false });
		// 1.000 − 50 = 950; − 20 = 930; − 600 = 330; − 20 = 310; − 25 = 285; − 25 = 260
		expect(upcoming()).toEqual([
			['2026-12-28', 95_000],
			['2026-12-30', 93_000],
			['2027-01-01', 33_000],
			['2027-01-06', 31_000],
			['2027-01-13', 28_500],
			['2027-01-20', 26_000]
		]);
	});

	it('shows a transfer on both accounts and once in the list of all', () => {
		order({ type: 'transfer', toAccountId: h.savings, name: 'Sparen' });
		expect(upcoming(h.giro)).toEqual([['2027-01-01', 40_000]]);
		expect(upcoming(h.savings)).toEqual([['2027-01-01', 560_000]]);
		expect(upcoming(h.cash)).toEqual([]);
		const [group] = upcomingDays(test.db, null, TODAY);
		expect(group).toMatchObject({ sumCents: 0, availableCents: 605_000 });
		expect(group.planned).toMatchObject([
			{ amountCents: -60_000, accountName: 'Giro', counterAccountName: 'Tagesgeld' }
		]);
		expect(upcomingDays(test.db, h.savings, TODAY)[0].planned).toMatchObject([
			{ amountCents: 60_000, accountName: 'Tagesgeld', counterAccountName: 'Giro' }
		]);
	});

	it('ends with the last run of an order and skips runs that are booked already', () => {
		const id = order({
			interval: 'weekly',
			dayOfMonth: null,
			startDate: '2026-12-28',
			endDate: '2027-01-11'
		});
		book('2027-01-04', 1_000, { recurringId: id });
		// 28 Dec order, 4 Jan the booking entered by hand instead, 11 Jan the last one
		expect(upcoming()).toEqual([
			['2026-12-28', 40_000],
			['2027-01-04', 39_000],
			['2027-01-11', -21_000]
		]);
	});

	it('reaches as far as the last booking, but shows no amount after a year', () => {
		order();
		book('2027-02-10', 1_000);
		book('2029-01-01', 1_000);
		const list = upcoming();
		expect(list.slice(0, 3)).toEqual([
			['2027-01-01', 40_000],
			['2027-02-01', -20_000],
			['2027-02-10', -21_000]
		]);
		expect(list.at(-1)).toEqual(['2029-01-01', null]);
	});

	it('puts what waits for confirmation right above today', () => {
		setSetting(test.db, 'recurring_auto_book', false);
		order({ startDate: '2026-12-01', amountCents: cents(10_000) });
		recurringJob(test.db, TODAY);
		expect(availableOnDays(test.db, h.giro, [TODAY]).availableOn[TODAY]).toBe(100_000);
		const groups = upcomingDays(test.db, h.giro, TODAY);
		expect(groups.at(-1)).toMatchObject({ date: null, availableCents: 90_000, sumCents: -10_000 });
		expect(groups.at(-1)!.planned).toMatchObject([{ date: '2026-12-01', name: 'Miete' }]);
		expect(groups[0]).toMatchObject({ date: '2027-01-01', availableCents: 80_000 });

		resolvePending(test.db, listPending(test.db)[0].id, true);
		expect(upcoming()).toEqual([['2027-01-01', 80_000]]);
	});
});

describe('the outlook comes true', () => {
	it('matches the balances after the app has really booked every day', () => {
		const card = account('credit_card');
		configureAutomation(test.db, card, { settlementDay: 5, settlementAccountId: h.giro }, TODAY);
		const depot = account('brokerage');
		const etf = createSecurity(test.db, {
			name: 'Test-ETF',
			isin: null,
			symbol: 'TST',
			kind: 'etf',
			currency: 'EUR',
			priceFetch: false
		});
		setPrice(test.db, etf, '2026-12-01', priceE4(100_000), 'manual');
		createSavingsPlan(test.db, {
			accountId: depot,
			securityId: etf,
			amountCents: cents(5_000),
			interval: 'monthly',
			dayOfMonth: 15,
			startDate: '2027-01-15',
			endDate: null,
			fundingAccountId: h.giro,
			active: true
		});
		order();
		order({ name: 'Gehalt', type: 'income', amountCents: cents(250_000), dayOfMonth: 28 });
		order({ name: 'Sparen', type: 'transfer', toAccountId: h.savings, dayOfMonth: 2 });
		const music = order({
			name: 'Musik',
			accountId: card,
			amountCents: cents(1_099),
			interval: 'weekly',
			dayOfMonth: null,
			startDate: '2026-12-26'
		});
		saveAmountChange(
			test.db,
			{ recurringId: music },
			{ validFrom: '2027-01-15', amountCents: cents(1_299) }
		);
		book('2026-12-20', 4_321, { accountId: card });
		book('2027-02-20', 1_234);

		// a purchase leaves the account in the list of all accounts, too
		for (const scope of [null, h.giro])
			expect(
				upcomingDays(test.db, scope, TODAY)
					.find((group) => group.date === '2027-01-15')!
					.planned.find((row) => row.name === 'Sparplan Test-ETF')
			).toMatchObject({ amountCents: -5_000, accountName: 'Giro', counterAccountName: null });

		const scopes = [null, h.giro, h.savings, card];
		const forecast = scopes.map((scope) => upcomingDays(test.db, scope, TODAY));
		expect(forecast[1].length).toBeGreaterThan(5);

		const seen = scopes.map(() => 0);
		for (let day = addDays(TODAY, 1); day <= '2027-02-20'; day = addDays(day, 1)) {
			recurringJob(test.db, day);
			const real = cashBalances(test.db, day);
			const spendable = [h.giro, h.savings, h.cash, card].reduce(
				(sum, id) => sum + real.get(id)!,
				0
			);
			scopes.forEach((scope, index) => {
				const group = forecast[index].find((entry) => entry.date === day);
				if (!group || group.availableCents === null) return;
				seen[index]++;
				expect(group.availableCents, `${day} ${index}`).toBe(
					scope === null ? spendable : real.get(scope)
				);
			});
		}
		// a single account without later bookings looks one month ahead
		expect(seen).toEqual(forecast.map((groups) => groups.length));
	});
});
