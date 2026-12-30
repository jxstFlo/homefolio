import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cents, fromMicro, priceE4 } from '../../../src/lib/money/index.ts';
import { createAccount } from '../../../src/lib/server/services/accounts.ts';
import {
	depotAllocation,
	depotHistory,
	depotIncome,
	depotPerformance,
	getWeights,
	setWeights
} from '../../../src/lib/server/services/analysis.ts';
import {
	createSecurity,
	createTrade,
	setPrice,
	type TradeInput
} from '../../../src/lib/server/services/portfolio.ts';
import { createHousehold } from '../../fixtures/data.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
let depot: string;
let etf: string;
let stock: string;

beforeEach(() => {
	test = createTestDb();
	const h = createHousehold(test.db);
	depot = createAccount(test.db, {
		name: 'Depot',
		bankId: h.bank,
		type: 'brokerage',
		openingBalanceCents: cents(0),
		openingDate: '2025-01-01',
		includeInNetWorth: true
	});
	etf = createSecurity(test.db, {
		name: 'Welt-ETF',
		isin: null,
		symbol: null,
		kind: 'etf',
		currency: 'EUR',
		priceFetch: false
	});
	stock = createSecurity(test.db, {
		name: 'Muster AG',
		isin: null,
		symbol: null,
		kind: 'stock',
		currency: 'EUR',
		priceFetch: false
	});
});
afterEach(() => test.cleanup());

const trade = (extra: Partial<TradeInput>): TradeInput => ({
	accountId: depot,
	securityId: etf,
	date: '2026-01-02',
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
const shares = (n: number) => fromMicro(n * 1_000_000);

describe('depotPerformance', () => {
	it('measures a single purchase: +10 % in exactly one year', () => {
		createTrade(
			test.db,
			trade({ date: '2025-11-15', quantity: shares(10), price: priceE4(1_000_000) })
		);
		setPrice(test.db, etf, '2026-11-15', priceE4(1_100_000), 'manual');
		const result = depotPerformance(test.db, 'Max', '2026-11-15');
		expect(result.total).toEqual({
			ttwrorBp: 1_000,
			irrBp: 1_000,
			startValueCents: 0,
			endValueCents: 110_000,
			gainCents: 10_000
		});
		expect(result.positions).toHaveLength(1);
		expect(result.positions[0]).toMatchObject({ name: 'Welt-ETF', ttwrorBp: 1_000 });
	});

	it('time-weighted return ignores when money was added, the IZF does not', () => {
		// 10 shares at 100 € → price rises to 110 € (+10 %) → 90 more shares at 110 € → price falls to 104,50 € (−5 %)
		createTrade(
			test.db,
			trade({ date: '2026-01-02', quantity: shares(10), price: priceE4(1_000_000) })
		);
		setPrice(test.db, etf, '2026-06-01', priceE4(1_100_000), 'manual');
		createTrade(
			test.db,
			trade({ date: '2026-06-02', quantity: shares(90), price: priceE4(1_100_000) })
		);
		setPrice(test.db, etf, '2026-11-15', priceE4(1_045_000), 'manual');

		const { total } = depotPerformance(test.db, 'Max', '2026-11-15');
		// 1,10 × 0,95 = 1,045 → +4,5 %
		expect(total.ttwrorBp).toBe(450);
		// in euros: paid 1.000 + 9.900 = 10.900 €, worth 10.450 € → −450 €
		expect(total.gainCents).toBe(-45_000);
		// less than one year: no yearly return
		expect(total.irrBp).toBeNull();
	});

	it('shows the IZF only from one year on: 1 % in two days are not 515 % a year', () => {
		const buy = (date: string) =>
			createTrade(test.db, trade({ date, quantity: shares(10), price: priceE4(1_000_000) }));
		buy('2026-11-13');
		setPrice(test.db, etf, '2026-11-15', priceE4(1_010_000), 'manual');
		expect(depotPerformance(test.db, 'Max', '2026-11-15').total).toMatchObject({
			ttwrorBp: 100,
			irrBp: null
		});
		buy('2025-11-15');
		const max = depotPerformance(test.db, 'Max', '2026-11-15').total;
		// 1.000 € for a year and 1.000 € for two days became 2.020 €
		expect(max.irrBp).toBeGreaterThan(150);
		expect(max.irrBp).toBeLessThan(210);
		expect(depotPerformance(test.db, '1J', '2026-11-15').total.irrBp).toBe(max.irrBp);
		expect(depotPerformance(test.db, '6M', '2026-11-15').total.irrBp).toBeNull();
	});

	it('includes dividends and sales in the return', () => {
		createTrade(
			test.db,
			trade({ date: '2026-01-02', quantity: shares(10), price: priceE4(1_000_000) })
		);
		createTrade(
			test.db,
			trade({ date: '2026-06-01', type: 'dividend', amountCents: cents(2_000) })
		);
		const { total } = depotPerformance(test.db, 'Max', '2026-11-15');
		// price unchanged, 20 € dividend on 1.000 € → +2 %
		expect(total.ttwrorBp).toBe(200);
		expect(total.gainCents).toBe(2_000);
	});

	it('can be limited to a period', () => {
		createTrade(
			test.db,
			trade({ date: '2025-01-02', quantity: shares(10), price: priceE4(1_000_000) })
		);
		setPrice(test.db, etf, '2025-12-31', priceE4(2_000_000), 'manual');
		setPrice(test.db, etf, '2026-11-15', priceE4(2_100_000), 'manual');
		// since the start of 2026: 2.000 € → 2.100 € = +5 %, although it doubled the year before
		const ytd = depotPerformance(test.db, 'YTD', '2026-11-15').total;
		expect(ytd).toMatchObject({
			ttwrorBp: 500,
			startValueCents: 200_000,
			endValueCents: 210_000,
			gainCents: 10_000
		});
		expect(depotPerformance(test.db, 'Max', '2026-11-15').total.ttwrorBp).toBe(11_000);
	});

	it('is empty without transactions', () => {
		expect(depotPerformance(test.db, 'Max', '2026-11-15')).toEqual({
			total: { ttwrorBp: null, irrBp: null, startValueCents: 0, endValueCents: 0, gainCents: 0 },
			positions: []
		});
	});
});

describe('depotHistory', () => {
	it('adds up value and invested money of all positions per day', () => {
		createTrade(
			test.db,
			trade({ date: '2026-01-02', quantity: shares(10), price: priceE4(1_000_000) })
		);
		createTrade(
			test.db,
			trade({
				securityId: stock,
				date: '2026-01-04',
				quantity: shares(2),
				price: priceE4(500_000)
			})
		);
		setPrice(test.db, etf, '2026-01-03', priceE4(1_100_000), 'manual');
		setPrice(test.db, stock, '2026-01-04', priceE4(400_000), 'manual');

		// 10 × 110 € = 1.100 €, from 4 January also 2 × 40 € = 80 € (bought for 100 €)
		expect(depotHistory(test.db, '2026-01-05').slice(1)).toEqual([
			{ date: '2026-01-03', valueCents: 110_000, investedCents: 100_000 },
			{ date: '2026-01-04', valueCents: 118_000, investedCents: 110_000 },
			{ date: '2026-01-05', valueCents: 118_000, investedCents: 110_000 }
		]);
	});

	it('is empty without transactions', () => {
		expect(depotHistory(test.db, '2026-01-05')).toEqual([]);
	});
});

describe('depotAllocation', () => {
	beforeEach(() => {
		// ETF 7.500 €, stock 2.500 €
		createTrade(test.db, trade({ quantity: shares(75), price: priceE4(1_000_000) }));
		createTrade(
			test.db,
			trade({ securityId: stock, quantity: shares(50), price: priceE4(500_000) })
		);
	});

	it('splits by kind and depot', () => {
		const result = depotAllocation(test.db);
		expect(result.kind).toEqual([
			{ name: 'ETF', valueCents: 750_000, shareBp: 7_500 },
			{ name: 'Aktie', valueCents: 250_000, shareBp: 2_500 }
		]);
		expect(result.depot).toEqual([{ name: 'Depot', valueCents: 1_000_000, shareBp: 10_000 }]);
		expect(result.region).toEqual([]);
	});

	it('splits by region when weights are maintained; the rest is unassigned', () => {
		setWeights(test.db, etf, 'region', [
			{ key: 'USA', weightBp: 6_000 },
			{ key: 'Europa', weightBp: 4_000 }
		]);
		expect(getWeights(test.db, etf, 'region').map((w) => w.key)).toEqual(['USA', 'Europa']);
		// ETF 7.500 €: USA 4.500 €, Europa 3.000 € · stock 2.500 € unassigned
		expect(depotAllocation(test.db).region).toEqual([
			{ name: 'USA', valueCents: 450_000, shareBp: 4_500 },
			{ name: 'Europa', valueCents: 300_000, shareBp: 3_000 },
			{ name: 'Nicht zugeordnet', valueCents: 250_000, shareBp: 2_500 }
		]);
	});
});

describe('depotIncome', () => {
	it('sums dividends per month and gains per year', () => {
		createTrade(
			test.db,
			trade({ date: '2025-03-01', quantity: shares(10), price: priceE4(1_000_000) })
		);
		createTrade(
			test.db,
			trade({
				date: '2025-12-10',
				type: 'dividend',
				amountCents: cents(2_500),
				taxesCents: cents(660)
			})
		);
		createTrade(
			test.db,
			trade({ date: '2026-06-10', type: 'dividend', amountCents: cents(3_000) })
		);
		createTrade(
			test.db,
			trade({
				date: '2026-10-05',
				type: 'sell',
				quantity: shares(4),
				price: priceE4(1_200_000),
				taxesCents: cents(2_100)
			})
		);

		const income = depotIncome(test.db, '2026-11-15');
		expect(income.months).toHaveLength(12);
		expect(income.months.find((m) => m.month === '2025-12')?.totalCents).toBe(2_500);
		expect(income.months.find((m) => m.month === '2026-06')?.totalCents).toBe(3_000);
		expect(income.years).toEqual([
			// sale: 480 € − 400 € = 80 € gain
			{ year: '2026', dividendsCents: 3_000, realizedCents: 8_000, taxesCents: 2_100 },
			{ year: '2025', dividendsCents: 2_500, realizedCents: 0, taxesCents: 660 }
		]);
	});
});
