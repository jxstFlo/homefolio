// Money that is paid in, moved or newly entered is no gain. Only
// price movements, income and costs count.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cents, priceE4, units } from '../../../src/lib/money/index.ts';
import { rangeChange } from '../../../src/lib/domain/networth.ts';
import {
	createAccount,
	setValuation,
	type AccountInput
} from '../../../src/lib/server/services/accounts.ts';
import { depotPerformance } from '../../../src/lib/server/services/analysis.ts';
import { netWorthHistory } from '../../../src/lib/server/services/changes.ts';
import { createGoal, goalOverview } from '../../../src/lib/server/services/goals.ts';
import {
	createSecurity,
	createTrade,
	depotTotals,
	setPrice,
	transferHolding,
	type TradeInput
} from '../../../src/lib/server/services/portfolio.ts';
import { createTransaction } from '../../../src/lib/server/services/transactions.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

const TODAY = '2026-11-15';
let test: TestDb;
let etf: string;

beforeEach(() => {
	test = createTestDb();
	etf = createSecurity(test.db, {
		name: 'Welt-ETF',
		isin: null,
		symbol: null,
		kind: 'etf',
		currency: 'EUR',
		priceFetch: false
	});
});
afterEach(() => test.cleanup());

const account = (type: string, opening = 0, more: Partial<AccountInput> = {}) =>
	createAccount(test.db, {
		name: type,
		bankId: null,
		type: type as 'checking',
		openingBalanceCents: cents(opening),
		openingDate: '2026-01-01',
		includeInNetWorth: true,
		...more
	});
const trade = (accountId: string, date: string, extra: Partial<TradeInput>) =>
	createTrade(test.db, {
		accountId,
		securityId: etf,
		date,
		type: 'buy',
		quantity: null,
		price: null,
		amountCents: null,
		feesCents: cents(0),
		taxesCents: cents(0),
		splitRatio: null,
		note: null,
		cashAccountId: null,
		...extra
	});
/** `pieces` for `euros` each */
const at = (pieces: number, euros: number) => ({
	quantity: units(pieces),
	price: priceE4(euros * 10_000)
});
const price = (date: string, euros: number) =>
	setPrice(test.db, etf, date, priceE4(euros * 10_000), 'manual');
const book = (
	type: 'income' | 'expense' | 'transfer',
	accountId: string,
	date: string,
	euros: number,
	toAccountId: string | null = null
) =>
	createTransaction(test.db, {
		type,
		date,
		amountCents: cents(euros * 100),
		accountId,
		toAccountId,
		categoryId: null,
		payee: null,
		note: null
	});
const change = (range: 'Max' | '1M' | '6M' = 'Max') => {
	const { points, outside } = netWorthHistory(test.db, TODAY);
	return rangeChange(points, range, TODAY, outside);
};

describe('return of the depot', () => {
	it('500 € plus a deposit of 500 € are worth 1.000 €: 0 %, not 100 %', () => {
		const depot = account('brokerage');
		trade(depot, '2026-10-01', at(5, 100));
		trade(depot, '2026-11-10', at(5, 100));
		for (const range of ['Max', '6M', '1M', 'YTD', '1J'] as const) {
			const { total, positions } = depotPerformance(test.db, range, TODAY);
			expect(total).toMatchObject({ endValueCents: 100_000, gainCents: 0, ttwrorBp: 0 });
			expect(positions[0]).toMatchObject({ gainCents: 0, ttwrorBp: 0 });
		}
		expect(depotTotals(test.db)).toMatchObject({
			valueCents: 100_000,
			gainCents: 0,
			gainBp: 0
		});
		expect(change()?.changeCents).toBe(0);
		expect(change('1M')?.changeCents).toBe(0);
	});

	it('money on the settlement account of the depot is no gain either', () => {
		const giro = account('checking', 100_000);
		const depot = account('brokerage');
		trade(depot, '2026-10-01', at(5, 100));
		book('transfer', giro, '2026-11-10', 500, depot);
		expect(depotPerformance(test.db, '1M', TODAY).total).toMatchObject({
			gainCents: 0,
			ttwrorBp: 0
		});
		expect(depotTotals(test.db)).toMatchObject({ valueCents: 50_000, gainCents: 0 });
		expect(change('1M')?.changeCents).toBe(0);
	});

	it('only the price movement counts next to a deposit', () => {
		// 500 € rise by 10 % to 550 €, then 550 € more (5 × 110 €) = 1.100 €: gain 50 €, 10 %
		const depot = account('brokerage');
		trade(depot, '2026-09-01', at(5, 100));
		price('2026-11-01', 110);
		trade(depot, '2026-11-10', at(5, 110));
		expect(depotPerformance(test.db, 'Max', TODAY).total).toMatchObject({
			endValueCents: 110_000,
			gainCents: 5_000,
			ttwrorBp: 1_000
		});
		expect(change()?.changeCents).toBe(5_000);
	});

	it('shares moved in from another bank arrive at their value of that day', () => {
		// bought elsewhere for 1.000 €, worth 1.500 € on arrival, 1.650 € today: 150 €, 10 %
		const depot = account('brokerage');
		price('2026-10-01', 150);
		trade(depot, '2026-10-05', { type: 'transfer_in', ...at(10, 100) });
		price('2026-11-01', 165);
		expect(depotPerformance(test.db, 'Max', TODAY).total).toMatchObject({
			gainCents: 15_000,
			ttwrorBp: 1_000
		});
		// since the purchase it is 650 € – that is what the depot page shows
		expect(depotTotals(test.db)).toMatchObject({ gainCents: 65_000 });
		expect(change('6M')?.changeCents).toBe(15_000);
	});

	it('shares without a price arrive at their cost, a fee for the move lowers the gain', () => {
		const depot = account('brokerage');
		trade(depot, '2026-10-05', { type: 'transfer_in', ...at(10, 100) });
		expect(depotPerformance(test.db, 'Max', TODAY).total).toMatchObject({
			gainCents: 0,
			ttwrorBp: 0
		});
		price('2026-10-01', 100);
		trade(depot, '2026-11-01', { type: 'transfer_in', ...at(10, 100), feesCents: cents(2_000) });
		expect(depotPerformance(test.db, 'Max', TODAY).total.gainCents).toBe(-2_000);
	});

	it('a fee for the whole depot lowers the gain and the return', () => {
		// 1.000 € without movement, 50 € fee: −50 €, −5 %
		const depot = account('brokerage');
		const giro = account('checking', 200_000);
		trade(depot, '2026-10-01', { ...at(10, 100), cashAccountId: giro });
		trade(depot, '2026-11-10', {
			type: 'fee',
			securityId: null,
			amountCents: cents(5_000),
			cashAccountId: giro
		});
		const { total, positions } = depotPerformance(test.db, 'Max', TODAY);
		expect(total).toMatchObject({ endValueCents: 100_000, gainCents: -5_000, ttwrorBp: -500 });
		expect(positions[0]).toMatchObject({ gainCents: 0, ttwrorBp: 0 });
		expect(depotPerformance(test.db, '1M', TODAY).total.gainCents).toBe(-5_000);
		// a real cost: it also lowers the change of the net worth
		expect(change()?.changeCents).toBe(-5_000);
	});
});

describe('change of the net worth', () => {
	it('a new account is no growth: 20.000 € that were there before', () => {
		const giro = account('checking', 500_000);
		account('savings', 2_000_000, { openingDate: '2026-11-05' });
		book('income', giro, '2026-11-06', 100);
		expect(change('1M')?.changeCents).toBe(10_000);
		expect(change()?.changeCents).toBe(10_000);
		// the parts add up: 5.000 € + 20.000 € + 100 €
		expect(netWorthHistory(test.db, TODAY).points.at(-1)?.valueCents).toBe(2_510_000);
	});

	it('neither are a house and a loan that are entered later', () => {
		account('checking', 500_000);
		account('loan', -20_000_000, { openingDate: '2026-11-05' });
		const house = account('asset', 30_000_000, { openingDate: '2026-11-05' });
		expect(change('1M')?.changeCents).toBe(0);
		// a new valuation is a real change
		setValuation(test.db, house, '2026-11-10', cents(30_500_000), null);
		expect(change('1M')?.changeCents).toBe(500_000);
	});

	it('a valuation older than the opening day is the first value of the asset', () => {
		account('checking', 500_000);
		const house = account('asset', 30_000_000, { openingDate: '2026-11-05' });
		setValuation(test.db, house, '2026-10-20', cents(29_000_000), null);
		// appears with 290.000 € and rises to 300.000 €
		expect(change('1M')?.changeCents).toBe(1_000_000);
	});

	it('money moved to an asset before its first valuation is replaced by it', () => {
		const giro = account('checking', 500_000);
		const car = account('asset', 0, { openingDate: '2026-11-05' });
		setValuation(test.db, car, '2026-11-05', cents(2_000_000), null);
		// a deposit of 1.000 € three days earlier; the car was there, not won
		book('transfer', giro, '2026-11-02', 1_000, car);
		expect(change('1M')?.changeCents).toBe(0);
		expect(change()?.changeCents).toBe(0);
	});

	it('an asset that is paid for on the day it is entered replaces the money', () => {
		// 4.000 € for gold: the value is entered by hand, the payment is a transfer
		const giro = account('checking', 500_000);
		const gold = account('asset', 0, { openingDate: '2026-11-05' });
		book('transfer', giro, '2026-11-05', 4_000, gold);
		setValuation(test.db, gold, '2026-11-05', cents(400_000), null);
		expect(change('1M')).toMatchObject({ changeCents: 0, outsideCents: 0 });
		setValuation(test.db, gold, '2026-11-10', cents(410_000), null);
		expect(change('1M')?.changeCents).toBe(10_000);
	});

	it('purchases and sales without an account are money from and to the outside', () => {
		const depot = account('brokerage');
		account('checking', 100_000);
		trade(depot, '2026-10-01', { ...at(10, 100), feesCents: cents(500) });
		// the fee of 5 € is gone
		expect(change()?.changeCents).toBe(-500);
		price('2026-11-01', 120);
		expect(change()?.changeCents).toBe(19_500);
		// selling half at the current price changes nothing
		trade(depot, '2026-11-10', { type: 'sell', ...at(5, 120) });
		expect(change()?.changeCents).toBe(19_500);
	});

	it('moving money to an account that does not count is no loss', () => {
		const giro = account('checking', 100_000);
		const other = account('savings', 0, { includeInNetWorth: false });
		book('transfer', giro, '2026-11-10', 300, other);
		expect(change()?.changeCents).toBe(0);
		// buying for a depot that does not count is the same
		const depot = account('brokerage', 0, { includeInNetWorth: false });
		trade(depot, '2026-11-11', { ...at(1, 100), cashAccountId: giro });
		expect(change()?.changeCents).toBe(0);
	});

	it('income, spending and moves between own accounts and wallets stay as they are', () => {
		const giro = account('checking', 100_000);
		const savings = account('savings');
		const [from, to] = [account('crypto_wallet'), account('crypto_wallet')];
		book('income', giro, '2026-10-01', 1_000);
		book('expense', giro, '2026-10-02', 400);
		book('transfer', giro, '2026-10-03', 200, savings);
		trade(from, '2026-10-04', { ...at(1, 100), cashAccountId: giro });
		price('2026-10-05', 150);
		transferHolding(test.db, {
			fromAccountId: from,
			toAccountId: to,
			securityId: etf,
			date: '2026-10-10',
			quantity: units(1),
			note: null
		});
		// 1.000 − 400 + 50 € price gain
		expect(change()?.changeCents).toBe(65_000);
	});
});

describe('savings rate of the goals', () => {
	const goal = (accountIds: string[] = []) =>
		createGoal(test.db, {
			name: 'Ziel',
			targetCents: cents(10_000_000),
			targetDate: null,
			accountIds
		});

	it('a new account does not count as saved', () => {
		const giro = account('checking', 500_000);
		account('savings', 2_000_000, { openingDate: '2026-11-05' });
		book('income', giro, '2026-11-06', 900);
		goal();
		// 900 € in 90 days = 300 € in 30 days
		expect(goalOverview(test.db, TODAY)[0].monthlyRateCents).toBe(30_000);
	});

	it('money moved into the accounts of the goal is saved money', () => {
		const giro = account('checking', 500_000);
		const savings = account('savings');
		const depot = account('brokerage');
		book('transfer', giro, '2026-11-06', 900, savings);
		trade(depot, '2026-11-06', at(9, 100));
		goal([savings, depot]);
		expect(goalOverview(test.db, TODAY)[0].monthlyRateCents).toBe(60_000);
		// shares that were there before are not
		trade(depot, '2026-11-07', { type: 'transfer_in', ...at(9, 100) });
		expect(goalOverview(test.db, TODAY)[0].monthlyRateCents).toBe(60_000);
	});
});
