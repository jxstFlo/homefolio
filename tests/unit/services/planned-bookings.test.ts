// Bookings and purchases entered for a later day count from their day on.
// The days are relative to the real one, because the pages use today's date.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addDays, toIsoDate } from '../../../src/lib/dates.ts';
import { cents, priceE4, units } from '../../../src/lib/money/index.ts';
import {
	cashBalances,
	createAccount,
	reconcileAccount,
	setValuation
} from '../../../src/lib/server/services/accounts.ts';
import { depotIncome } from '../../../src/lib/server/services/analysis.ts';
import { createGoal, goalOverview } from '../../../src/lib/server/services/goals.ts';
import { accountValues, netWorthBreakdown } from '../../../src/lib/server/services/networth.ts';
import {
	createSecurity,
	createTrade,
	depotTotals,
	latestEurPrice,
	getSecurity,
	listPositions
} from '../../../src/lib/server/services/portfolio.ts';
import { accountSeries } from '../../../src/lib/server/services/snapshots.ts';
import { createTransaction } from '../../../src/lib/server/services/transactions.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
beforeEach(() => {
	test = createTestDb();
});
afterEach(() => test.cleanup());

const today = toIsoDate();
const tomorrow = addDays(today, 1);

const account = (type: string, opening: number) =>
	createAccount(test.db, {
		name: type,
		bankId: null,
		type: type as 'checking',
		openingBalanceCents: cents(opening),
		openingDate: addDays(today, -30),
		includeInNetWorth: true
	});
const spend = (accountId: string, date: string, amount: number) =>
	createTransaction(test.db, {
		type: 'expense',
		date,
		amountCents: cents(amount),
		accountId,
		toAccountId: null,
		categoryId: null,
		payee: null,
		note: null
	});

describe('bookings for a later day', () => {
	it('today counts, tomorrow does not count yet', () => {
		// 1.000 € − 100 € today = 900 €; the 300 € of tomorrow follow tomorrow: 600 €
		const giro = account('checking', 100_000);
		spend(giro, today, 10_000);
		spend(giro, tomorrow, 30_000);
		expect(cashBalances(test.db).get(giro)).toBe(90_000);
		expect(accountValues(test.db).get(giro)).toBe(90_000);
		expect(accountValues(test.db, tomorrow).get(giro)).toBe(60_000);
		expect(netWorthBreakdown(test.db).netWorthCents).toBe(90_000);
		// number and history agree: no jump on the last day
		const history = accountSeries(test.db, giro, today, cents(90_000));
		expect(history.at(-1)?.valueCents).toBe(90_000);
		expect(accountSeries(test.db, giro, tomorrow, cents(60_000)).slice(-2)).toEqual([
			{ date: today, valueCents: 90_000 },
			{ date: tomorrow, valueCents: 60_000 }
		]);
	});

	it('reconciling today ignores them and leaves the balance at the entered amount', () => {
		const giro = account('checking', 100_000);
		spend(giro, tomorrow, 30_000);
		// the bank shows 1.000 €: nothing to correct
		expect(reconcileAccount(test.db, giro, cents(100_000), today)).toBe(0);
		expect(reconcileAccount(test.db, giro, cents(98_000), today)).toBe(-2_000);
		expect(cashBalances(test.db).get(giro)).toBe(98_000);
		expect(cashBalances(test.db, tomorrow).get(giro)).toBe(68_000);
	});

	it('a valuation for a later day and a goal follow the same rule', () => {
		const car = account('asset', 1_000_000);
		setValuation(test.db, car, tomorrow, cents(900_000), null);
		createGoal(test.db, {
			name: 'Ziel',
			targetCents: cents(2_000_000),
			targetDate: null,
			accountIds: [car]
		});
		expect(accountValues(test.db).get(car)).toBe(1_000_000);
		expect(goalOverview(test.db, today)[0].currentCents).toBe(1_000_000);
		expect(goalOverview(test.db, tomorrow)[0].currentCents).toBe(900_000);
	});
});

describe('depot transactions for a later day', () => {
	it('a purchase counts from its day on, in the depot and on the account that pays', () => {
		const [giro, depot] = [account('checking', 100_000), account('brokerage', 0)];
		const etf = createSecurity(test.db, {
			name: 'ETF',
			isin: null,
			symbol: null,
			kind: 'etf',
			currency: 'EUR',
			priceFetch: false
		});
		const buy = (date: string, quantity: number, price: number) =>
			createTrade(test.db, {
				accountId: depot,
				securityId: etf,
				date,
				type: 'buy',
				quantity: units(quantity),
				price: priceE4(price * 10_000),
				amountCents: null,
				feesCents: cents(0),
				taxesCents: cents(0),
				splitRatio: null,
				note: null,
				cashAccountId: giro
			});
		buy(today, 1, 100);
		buy(tomorrow, 2, 150);
		// today: 1 × 100 €, paid 100 €; the price of tomorrow's purchase is not used either
		expect(listPositions(test.db)).toMatchObject([{ quantity: units(1), valueCents: 10_000 }]);
		expect(depotTotals(test.db)).toMatchObject({ investedCents: 10_000, gainCents: 0 });
		expect(latestEurPrice(test.db, getSecurity(test.db, etf)!)?.price).toBe(priceE4(1_000_000));
		expect(accountValues(test.db).get(giro)).toBe(90_000);
		expect(netWorthBreakdown(test.db).netWorthCents).toBe(100_000);
		// tomorrow: 3 × 150 € = 450 €, paid 100 € + 300 €
		expect(accountValues(test.db, tomorrow).get(depot)).toBe(45_000);
		expect(accountValues(test.db, tomorrow).get(giro)).toBe(60_000);
	});

	it('a tax for a later day is not yet in the figures of the year', () => {
		const depot = account('brokerage', 0);
		createTrade(test.db, {
			accountId: depot,
			securityId: null,
			date: tomorrow,
			type: 'tax',
			quantity: null,
			price: null,
			amountCents: cents(1_000),
			feesCents: cents(0),
			taxesCents: cents(0),
			splitRatio: null,
			note: null,
			cashAccountId: null
		});
		expect(depotIncome(test.db, today).years).toEqual([]);
		expect(depotIncome(test.db, tomorrow).years).toMatchObject([{ taxesCents: 1_000 }]);
	});
});
