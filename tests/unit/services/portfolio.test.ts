import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recurringJob } from '../../../src/jobs/recurring-run.ts';
import { cents, priceE4, fromMicro, type Cents } from '../../../src/lib/money/index.ts';
import { yahooAdapter } from '../../../src/lib/prices/yahoo.ts';
import { cashBalances, createAccount } from '../../../src/lib/server/services/accounts.ts';
import { depotSummary } from '../../../src/lib/server/services/depot-summary.ts';
import { accountValues } from '../../../src/lib/server/services/networth.ts';
import { listPending, resolvePending } from '../../../src/lib/server/services/pending.ts';
import {
	createSecurity,
	createTrade,
	deleteSecurity,
	deleteTrade,
	depotDailyValues,
	getSecurity,
	getTrade,
	latestEurPrice,
	listPositions,
	listPrices,
	listTrades,
	PortfolioError,
	setFxRate,
	setPrice,
	updateTrade,
	type TradeInput
} from '../../../src/lib/server/services/portfolio.ts';
import {
	fetchAllPrices,
	fetchFxRates,
	fetchPricesFor
} from '../../../src/lib/server/services/price-fetch.ts';
import {
	createSavingsPlan,
	getSavingsPlan,
	runSavingsPlans
} from '../../../src/lib/server/services/savings-plans.ts';
import { netWorthSeries, rebuildSnapshots } from '../../../src/lib/server/services/snapshots.ts';
import { getTransaction, listTransactions } from '../../../src/lib/server/services/transactions.ts';
import { setSetting } from '../../../src/lib/server/settings.ts';
import { createHousehold } from '../../fixtures/data.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';
import {
	ECB_HISTORY_XML,
	ECB_XML,
	jsonFetch,
	YAHOO_CHART,
	YAHOO_SEARCH
} from '../../fixtures/market.ts';

let test: TestDb;
let h: ReturnType<typeof createHousehold>;
let depot: string;
let etf: string;

beforeEach(() => {
	test = createTestDb();
	h = createHousehold(test.db);
	depot = createAccount(test.db, {
		name: 'Depot',
		bankId: h.bank,
		type: 'brokerage',
		openingBalanceCents: cents(0),
		openingDate: '2026-01-01',
		includeInNetWorth: true
	});
	etf = createSecurity(test.db, {
		name: 'Welt-ETF',
		isin: 'IE00TEST0001',
		symbol: null,
		kind: 'etf',
		currency: 'EUR',
		priceFetch: true
	});
});
afterEach(() => test.cleanup());

const shares = (n: number) => fromMicro(Math.round(n * 1_000_000));
const trade = (extra: Partial<TradeInput>): TradeInput => ({
	accountId: depot,
	securityId: etf,
	date: '2026-11-02',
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
const buy = (date: string, n: number, price: number, extra: Partial<TradeInput> = {}) =>
	createTrade(test.db, trade({ date, quantity: shares(n), price: priceE4(price), ...extra }));

describe('trades', () => {
	it('calculates the total from quantity × price', () => {
		// 10 × 100,00 € = 1.000,00 €
		const id = buy('2026-11-02', 10, 1_000_000);
		expect(getTrade(test.db, id)).toMatchObject({
			amountCents: 100_000,
			quantity: fromMicro(10_000_000),
			price: priceE4(1_000_000)
		});
	});

	it('calculates the quantity from total and price', () => {
		// 500,00 € at 123,45 € → 4,050223 shares
		const id = createTrade(
			test.db,
			trade({ amountCents: cents(50_000), price: priceE4(1_234_500) })
		);
		expect(getTrade(test.db, id)?.quantity).toBe(fromMicro(4_050_223));
	});

	it('needs two of quantity, price and total', () => {
		try {
			createTrade(test.db, trade({ quantity: shares(1) }));
			expect.unreachable();
		} catch (error) {
			expect((error as PortfolioError).errors.quantity).toMatch(/zwei der drei/);
		}
	});

	it('only books on depots', () => {
		expect(() =>
			createTrade(
				test.db,
				trade({ accountId: h.giro, quantity: shares(1), price: priceE4(10_000) })
			)
		).toThrow(PortfolioError);
	});

	it('never lets more be sold than was held at that time', () => {
		buy('2026-11-10', 5, 1_000_000);
		const sell = (date: string, n: number) =>
			createTrade(
				test.db,
				trade({ type: 'sell', date, quantity: shares(n), price: priceE4(1_100_000) })
			);
		expect(() => sell('2026-11-12', 6)).toThrow(/nicht im Depot/);
		// a sale dated before the purchase is impossible as well
		expect(() => sell('2026-11-05', 1)).toThrow(/nicht im Depot/);
		sell('2026-11-12', 5);
		// and a purchase that later sales depend on cannot be deleted
		const purchase = listTrades(test.db).find((t) => t.type === 'buy')!;
		expect(() => deleteTrade(test.db, purchase.id)).toThrow(/späteren Verkäufe/);
	});

	it('remembers the trade price so the position has a value right away', () => {
		buy('2026-11-02', 10, 1_000_000);
		expect(latestEurPrice(test.db, getSecurity(test.db, etf)!)).toEqual({
			price: priceE4(1_000_000),
			date: '2026-11-02'
		});
	});
});

describe('positions and depot value', () => {
	beforeEach(() => {
		buy('2026-11-02', 10, 1_000_000, { feesCents: cents(100) });
		buy('2026-11-05', 10, 1_200_000);
		createTrade(
			test.db,
			trade({
				type: 'sell',
				date: '2026-11-09',
				quantity: shares(5),
				price: priceE4(1_300_000)
			})
		);
		setPrice(test.db, etf, '2026-11-13', priceE4(1_255_000), 'manual');
	});

	it('shows quantity, average cost, value and gain', () => {
		const [position] = listPositions(test.db);
		// cost: 1.001 + 1.200 = 2.201 € for 20 → sold 5 → cost part 550,25 € → rest 1.650,75 €
		// value: 15 × 125,50 € = 1.882,50 € → +231,75 € → +14,04 %
		expect(position).toMatchObject({
			securityName: 'Welt-ETF',
			quantity: fromMicro(15_000_000),
			costCents: 165_075,
			averagePrice: priceE4(1_100_500),
			price: priceE4(1_255_000),
			priceDate: '2026-11-13',
			valueCents: 188_250,
			gainCents: 23_175,
			gainBp: 1_404,
			// 650,00 € − 550,25 € = 99,75 €
			realizedCents: 9_975
		});
	});

	it('values the position as of a past day with the price of that day', () => {
		const [position] = listPositions(test.db, '2026-11-06');
		// 20 shares × 120,00 € (price from the purchase on the 5th)
		expect(position).toMatchObject({
			quantity: fromMicro(20_000_000),
			valueCents: 240_000,
			priceDate: '2026-11-05'
		});
	});

	it('adds the positions to the value of the depot account and the dashboard tile', () => {
		expect(accountValues(test.db).get(depot)).toBe(188_250);
		expect(depotSummary(test.db)).toEqual({
			valueCents: 188_250,
			gainCents: 23_175,
			gainBp: 1_404
		});
	});

	it('feeds the net worth history day by day', () => {
		const values = depotDailyValues(test.db, '2026-11-13').sort((a, b) =>
			a.date < b.date ? -1 : 1
		);
		const on = (date: string) => values.find((v) => v.date === date);
		expect(on('2026-11-01')).toBeUndefined();
		// 2nd: 10 × 100 € · 5th: 20 × 120 € · 9th: 15 × 130 € · 13th: 15 × 125,50 €
		expect(on('2026-11-02')).toMatchObject({ valueCents: 100_000, investedCents: 100_100 });
		expect(on('2026-11-04')?.valueCents).toBe(100_000);
		expect(on('2026-11-05')?.valueCents).toBe(240_000);
		expect(on('2026-11-09')?.valueCents).toBe(195_000);
		expect(on('2026-11-13')).toMatchObject({ valueCents: 188_250, investedCents: 165_075 });

		rebuildSnapshots(test.db, '2026-11-13');
		// household 6.050 € + depot 1.882,50 €
		expect(netWorthSeries(test.db).at(-1)).toEqual({ date: '2026-11-13', valueCents: 793_250 });
	});

	it('shows no depot tile once everything is sold', () => {
		createTrade(
			test.db,
			trade({
				type: 'sell',
				date: '2026-11-14',
				quantity: shares(15),
				price: priceE4(1_255_000)
			})
		);
		expect(depotSummary(test.db)).toBeNull();
		expect(listPositions(test.db)[0].quantity).toBe(fromMicro(0));
	});
});

describe('counter-booking on the cash account', () => {
	it('takes the purchase price plus fees from the account, without counting as an expense', () => {
		const id = buy('2026-11-02', 10, 1_000_000, { feesCents: cents(100), cashAccountId: h.giro });
		// 1.000,00 € − 1.001,00 € = −1,00 €
		expect(cashBalances(test.db).get(h.giro)).toBe(-100);
		const row = listTransactions(test.db).rows[0];
		expect(row).toMatchObject({ type: 'transfer', amountCents: -100_100, payee: 'Kauf Welt-ETF' });
		expect(getTransaction(test.db, row.id)?.tradeId).toBe(id);
	});

	it('follows changes to the trade and disappears with it', () => {
		const id = buy('2026-11-02', 10, 1_000_000, { cashAccountId: h.giro });
		updateTrade(
			test.db,
			id,
			trade({ quantity: shares(5), price: priceE4(1_000_000), cashAccountId: h.savings })
		);
		expect(cashBalances(test.db).get(h.giro)).toBe(100_000);
		expect(cashBalances(test.db).get(h.savings)).toBe(450_000);
		expect(getTrade(test.db, id)?.cashAccountId).toBe(h.savings);

		deleteTrade(test.db, id);
		expect(cashBalances(test.db).get(h.savings)).toBe(500_000);
		expect(listTransactions(test.db).rows).toHaveLength(0);
	});

	it('books a dividend net of tax as income in the category Dividenden', () => {
		buy('2026-11-02', 10, 1_000_000);
		createTrade(
			test.db,
			trade({
				type: 'dividend',
				date: '2026-11-10',
				amountCents: cents(2_500),
				taxesCents: cents(660),
				cashAccountId: h.giro
			})
		);
		expect(listTransactions(test.db).rows[0]).toMatchObject({
			type: 'income',
			amountCents: 1_840,
			categoryName: 'Dividenden'
		});
		expect(listPositions(test.db)[0]).toMatchObject({ dividendsCents: 2_500, taxesCents: 660 });
	});
});

describe('prices', () => {
	it('a manual price always wins over an automatic one for the same day', () => {
		setPrice(test.db, etf, '2026-11-13', priceE4(1_000_000), 'manual');
		setPrice(test.db, etf, '2026-11-13', priceE4(999_000), 'auto');
		expect(listPrices(test.db, etf)[0]).toMatchObject({
			close: priceE4(1_000_000),
			source: 'manual'
		});
		setPrice(test.db, etf, '2026-11-12', priceE4(990_000), 'auto');
		setPrice(test.db, etf, '2026-11-12', priceE4(991_000), 'auto');
		setPrice(test.db, etf, '2026-11-12', priceE4(1_010_000), 'manual');
		expect(listPrices(test.db, etf)[1]).toMatchObject({
			close: priceE4(1_010_000),
			source: 'manual'
		});
	});

	it('converts foreign prices with the latest ECB rate', () => {
		const usStock = createSecurity(test.db, {
			name: 'US-Aktie',
			isin: null,
			symbol: 'USX',
			kind: 'stock',
			currency: 'USD',
			priceFetch: true
		});
		setPrice(test.db, usStock, '2026-11-13', priceE4(1_081_200), 'manual');
		const security = getSecurity(test.db, usStock)!;
		// without a rate the value is unknown
		expect(latestEurPrice(test.db, security)).toBeNull();
		setFxRate(test.db, '2026-11-12', 'USD', 1_081_200);
		expect(latestEurPrice(test.db, security)).toEqual({
			price: priceE4(1_000_000),
			date: '2026-11-13'
		});
	});

	it('are fetched for held securities, finding the ticker by ISIN', async () => {
		buy('2026-11-02', 10, 1_000_000);
		const adapter = yahooAdapter(
			jsonFetch({ '/v8/finance/chart/TEST.DE': YAHOO_CHART, '/v1/finance/search': YAHOO_SEARCH })
		);
		expect(await fetchAllPrices(test.db, adapter, '2026-11-14')).toBe(
			'2 Kurse für 1 Wertpapiere gespeichert'
		);
		expect(getSecurity(test.db, etf)?.symbol).toBe('TEST.DE');
		expect(listPrices(test.db, etf).map((p) => [p.date, p.close, p.source])).toEqual([
			['2026-11-13', priceE4(1_031_235), 'auto'],
			['2026-11-11', priceE4(1_015_000), 'auto'],
			// the purchase price, until a closing price of that day is loaded
			['2026-11-02', priceE4(1_000_000), 'auto']
		]);
		// 10 × 103,1235 € = 1.031,24 €
		expect(listPositions(test.db)[0].valueCents).toBe(103_124);
	});

	it('are not fetched for securities that are not held or have the fetch switched off', async () => {
		const adapter = yahooAdapter(jsonFetch({}));
		expect(await fetchAllPrices(test.db, adapter, '2026-11-14')).toBe(
			'0 Kurse für 0 Wertpapiere gespeichert'
		);
	});

	it('report a currency mismatch instead of storing wrong values', async () => {
		const usd = {
			chart: {
				result: [{ ...YAHOO_CHART.chart.result[0], meta: { currency: 'USD', gmtoffset: 0 } }]
			}
		};
		const adapter = yahooAdapter(
			jsonFetch({ '/v8/finance/chart/': usd, '/v1/finance/search': YAHOO_SEARCH })
		);
		await expect(
			fetchPricesFor(test.db, getSecurity(test.db, etf)!, adapter, '2026-11-14')
		).rejects.toThrow(/Währung/);
		expect(listPrices(test.db, etf)).toHaveLength(0);
	});

	it('exchange rates are only fetched when a foreign currency is used', async () => {
		const fetchFn = jsonFetch({
			'eurofxref-daily.xml': ECB_XML,
			'eurofxref-hist-90d.xml': ECB_HISTORY_XML
		});
		expect(await fetchFxRates(test.db, fetchFn)).toMatch(/Keine Fremdwährungen/);
		createSecurity(test.db, {
			name: 'US-Aktie',
			isin: null,
			symbol: 'USX',
			kind: 'stock',
			currency: 'USD',
			priceFetch: true
		});
		// a new currency: the last 90 days at once (only USD is stored)
		expect(await fetchFxRates(test.db, fetchFn)).toBe(
			'3 Wechselkurse der letzten 3 Tage gespeichert'
		);
		// afterwards only the rate of the day
		expect(await fetchFxRates(test.db, fetchFn)).toBe('1 Wechselkurse vom 2026-11-13 gespeichert');
	});
});

describe('savings plans', () => {
	const plan = (extra = {}) =>
		createSavingsPlan(test.db, {
			accountId: depot,
			securityId: etf,
			amountCents: cents(5_000) as Cents,
			interval: 'monthly',
			dayOfMonth: 1,
			startDate: '2026-11-01',
			endDate: null,
			fundingAccountId: h.giro,
			active: true,
			...extra
		});

	it('buy as many shares as the amount pays for at the last known price', () => {
		setPrice(test.db, etf, '2026-10-30', priceE4(1_234_500), 'manual');
		const id = plan();
		expect(runSavingsPlans(test.db, '2026-11-01', true)).toMatchObject({ executed: 1, errors: [] });

		// 50,00 € / 123,45 € = 0,405022 shares
		expect(listTrades(test.db)[0]).toMatchObject({
			type: 'buy',
			quantity: fromMicro(405_022),
			amountCents: 5_000,
			fromSavingsPlan: true
		});
		expect(cashBalances(test.db).get(h.giro)).toBe(95_000);
		expect(getSavingsPlan(test.db, id)?.nextDueDate).toBe('2026-12-01');
		// running again changes nothing
		expect(runSavingsPlans(test.db, '2026-11-15', true).executed).toBe(0);
	});

	it('wait when no price is known and try again later', () => {
		const id = plan();
		const result = runSavingsPlans(test.db, '2026-11-01', true);
		expect(result.executed).toBe(0);
		expect(result.errors[0]).toMatch(/kein Kurs/);
		expect(getSavingsPlan(test.db, id)?.nextDueDate).toBe('2026-11-01');

		setPrice(test.db, etf, '2026-10-30', priceE4(1_000_000), 'manual');
		expect(runSavingsPlans(test.db, '2026-11-02', true).executed).toBe(1);
		expect(listTrades(test.db)[0].date).toBe('2026-11-01');
	});

	it('wait for confirmation together with standing orders when automatic booking is off', () => {
		setPrice(test.db, etf, '2026-10-30', priceE4(1_000_000), 'manual');
		plan();
		setSetting(test.db, 'recurring_auto_book', false);
		expect(recurringJob(test.db, '2026-11-01')).toBe('0 gebucht, 1 zur Bestätigung vorgemerkt');

		const [pending] = listPending(test.db);
		expect(pending).toMatchObject({ name: 'Sparplan Welt-ETF', amountCents: 5_000 });
		resolvePending(test.db, pending.id, true);
		expect(listTrades(test.db)).toHaveLength(1);
		expect(listPending(test.db)).toHaveLength(0);
	});
});

describe('securities', () => {
	it('must have a unique ISIN', () => {
		expect(() =>
			createSecurity(test.db, {
				name: 'Kopie',
				isin: 'IE00TEST0001',
				symbol: null,
				kind: 'etf',
				currency: 'EUR',
				priceFetch: true
			})
		).toThrow(/ISIN/);
	});

	it('cannot be deleted while transactions refer to them', () => {
		const id = buy('2026-11-02', 1, 1_000_000);
		expect(() => deleteSecurity(test.db, etf)).toThrow(PortfolioError);
		deleteTrade(test.db, id);
		deleteSecurity(test.db, etf);
		expect(getSecurity(test.db, etf)).toBeUndefined();
	});
});
