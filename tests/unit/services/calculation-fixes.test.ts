// Calculations that are easy to get wrong; the expected values are calculated by hand (comments).
// Standing orders and savings plans: order-changes.test.ts.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cents, parseQuantity, priceE4, units, type Cents } from '../../../src/lib/money/index.ts';
import { yahooAdapter } from '../../../src/lib/prices/yahoo.ts';
import {
	cashBalances,
	createAccount,
	listValuations,
	reconcileAccount,
	setValuation
} from '../../../src/lib/server/services/accounts.ts';
import { depotIncome, depotPerformance } from '../../../src/lib/server/services/analysis.ts';
import { getPriceLink, savePriceLink } from '../../../src/lib/server/services/asset-prices.ts';
import {
	budgetOverview,
	budgetTotals,
	createBudget,
	setBudgetOverride,
	updateBudget
} from '../../../src/lib/server/services/budgets.ts';
import { createCategory } from '../../../src/lib/server/services/categories.ts';
import { accountValues } from '../../../src/lib/server/services/networth.ts';
import { recurringNotifications } from '../../../src/lib/server/services/notifications.ts';
import {
	createSecurity,
	createTrade,
	deleteTrade,
	depotTotals,
	getSecurity,
	latestEurPrice,
	listPositions,
	listPrices,
	listTrades,
	PortfolioError,
	setFxRate,
	setPrice,
	transferHolding,
	updateTrade,
	type TradeInput
} from '../../../src/lib/server/services/portfolio.ts';
import {
	fetchAllPrices,
	fetchFxRates,
	fetchPricesFor
} from '../../../src/lib/server/services/price-fetch.ts';
import { createRecurring, runRecurring } from '../../../src/lib/server/services/recurring.ts';
import {
	createSavingsPlan,
	runSavingsPlans
} from '../../../src/lib/server/services/savings-plans.ts';
import { netWorthSeries, rebuildSnapshots } from '../../../src/lib/server/services/snapshots.ts';
import { loadTaxData } from '../../../src/lib/server/services/tax.ts';
import { readTaxSettings } from '../../../src/lib/server/services/tax-settings.ts';
import { createTransaction, dayTotal } from '../../../src/lib/server/services/transactions.ts';
import { addDays } from '../../../src/lib/dates.ts';
import { trades, transactions } from '../../../src/lib/db/schema.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';
import { ECB_XML, jsonFetch } from '../../fixtures/market.ts';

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
const input = (extra: Partial<TradeInput>): TradeInput => ({
	accountId: '',
	securityId: null,
	date: TODAY,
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
const trade = (
	accountId: string,
	securityId: string | null,
	type: TradeInput['type'],
	date: string,
	extra: Partial<TradeInput> = {}
) => createTrade(test.db, input({ accountId, securityId, type, date, ...extra }));
const euro = (value: number) => priceE4(Math.round(value * 10_000));
const position = () => listPositions(test.db)[0];
const seriesOn = (date: string, accountIds?: string[]) => {
	rebuildSnapshots(test.db, TODAY);
	return netWorthSeries(test.db, accountIds).find((point) => point.date === date)?.valueCents;
};
const chart = (currency: string, days: [string, number][]) => ({
	chart: {
		result: [
			{
				meta: { currency, gmtoffset: 0 },
				timestamp: days.map(([day]) => Date.parse(`${day}T08:00:00Z`) / 1000),
				indicators: { quote: [{ close: days.map(([, price]) => price) }] }
			}
		],
		error: null
	}
});

describe('a transfer between wallets is neither gain nor loss', () => {
	const setup = () => {
		const [from, to] = [account('crypto_wallet'), account('crypto_wallet')];
		const coin = security('crypto');
		trade(from, coin, 'buy', '2026-03-02', { quantity: units(1), price: euro(30_000) });
		setPrice(test.db, coin, '2026-12-01', euro(50_000), 'auto');
		return { from, to, coin };
	};

	it('gain and returns stay the same: 1 coin bought at 30.000 €, now 50.000 €', () => {
		const { from, to, coin } = setup();
		const before = depotPerformance(test.db, 'Max', TODAY).total;
		// 50.000 − 30.000 = 20.000 € = 66,67 %
		expect(before).toMatchObject({ gainCents: 2_000_000, ttwrorBp: 6_667 });
		transferHolding(test.db, {
			fromAccountId: from,
			toAccountId: to,
			securityId: coin,
			date: '2026-12-10',
			quantity: units(1),
			note: null
		});
		const after = depotPerformance(test.db, 'Max', TODAY);
		expect(after.total).toEqual(before);
		expect(after.positions[0]).toMatchObject({ gainCents: 2_000_000, ttwrorBp: 6_667 });
		// nothing happened in the last month but the price jump on 1 December (30.000 → 50.000)
		expect(depotPerformance(test.db, '1M', TODAY).total.gainCents).toBe(2_000_000);
	});

	it('also when the price moves on the day of a partial transfer', () => {
		const { from, to, coin } = setup();
		setPrice(test.db, coin, '2026-12-10', euro(60_000), 'auto');
		const before = depotPerformance(test.db, 'Max', TODAY).total;
		transferHolding(test.db, {
			fromAccountId: from,
			toAccountId: to,
			securityId: coin,
			date: '2026-12-10',
			quantity: parseQuantity('0,3'),
			note: null
		});
		expect(depotPerformance(test.db, 'Max', TODAY).total).toEqual(before);
	});
});

describe('correcting a purchase', () => {
	it('more shares at the same price cost more, the prefilled amount does not count', () => {
		const [depot, etf] = [account('brokerage'), security()];
		const id = trade(depot, etf, 'buy', '2026-12-01', { quantity: units(10), price: euro(50) });
		// the form sends all three fields, only the number of shares was changed
		const edited = input({
			accountId: depot,
			securityId: etf,
			date: '2026-12-01',
			quantity: units(12),
			price: euro(50),
			amountCents: cents(50_000)
		});
		updateTrade(test.db, id, edited);
		// 12 × 50 = 600 €
		expect(position()).toMatchObject({ costCents: 60_000, averagePrice: priceE4(500_000) });
		// a new price alone: 12 × 40 = 480 €
		updateTrade(test.db, id, { ...edited, price: euro(40), amountCents: cents(60_000) });
		expect(position().costCents).toBe(48_000);
		// a new amount alone: 540 € ÷ 12 = 45 €
		updateTrade(test.db, id, { ...edited, price: euro(40), amountCents: cents(54_000) });
		expect(listTrades(test.db)[0]).toMatchObject({ amountCents: 54_000, price: priceE4(450_000) });
		// nothing but the note: all values stay
		updateTrade(test.db, id, {
			...edited,
			price: euro(45),
			amountCents: cents(54_000),
			note: 'x'
		});
		expect(listTrades(test.db)[0]).toMatchObject({ amountCents: 54_000, price: priceE4(450_000) });
	});

	it('a savings plan purchase keeps its fixed amount', () => {
		const [depot, etf] = [account('brokerage'), security()];
		const id = trade(depot, etf, 'buy', '2026-12-01', {
			quantity: parseQuantity('0,5'),
			price: euro(100),
			amountCents: cents(5_000)
		});
		test.db.$client.pragma('foreign_keys = OFF');
		test.db.$client.prepare("UPDATE trades SET savings_plan_id = 'plan'").run();
		updateTrade(
			test.db,
			id,
			input({
				accountId: depot,
				securityId: etf,
				date: '2026-12-01',
				quantity: parseQuantity('0,4'),
				price: euro(100),
				amountCents: cents(5_000)
			})
		);
		// 50 € for 0,4 shares = 125 € per share
		expect(listTrades(test.db)[0]).toMatchObject({ amountCents: 5_000, price: priceE4(1_250_000) });
	});

	it('a mistyped price disappears with the correction', () => {
		const [depot, etf] = [account('brokerage'), security()];
		const wrong = { quantity: units(10), price: euro(1_000) };
		const id = trade(depot, etf, 'buy', '2026-12-18', wrong);
		updateTrade(
			test.db,
			id,
			input({
				accountId: depot,
				securityId: etf,
				date: '2026-12-18',
				quantity: units(10),
				price: euro(100)
			})
		);
		// 10 × 100 = 1.000 €, no gain
		expect(depotTotals(test.db)).toMatchObject({
			valueCents: 100_000,
			investedCents: 100_000,
			gainCents: 0
		});
	});

	it('and with the deleted purchase, but prices from elsewhere stay', () => {
		const [depot, etf] = [account('brokerage'), security()];
		setPrice(test.db, etf, '2026-12-17', euro(99), 'manual');
		const id = trade(depot, etf, 'buy', '2026-12-18', {
			quantity: units(10),
			price: euro(1_000)
		});
		const same = trade(depot, etf, 'buy', '2026-12-17', { quantity: units(1), price: euro(98) });
		deleteTrade(test.db, id);
		deleteTrade(test.db, same);
		expect(listPrices(test.db, etf).map((p) => [p.date, p.close])).toEqual([
			['2026-12-17', priceE4(990_000)]
		]);
	});

	it('after deleting one of two purchases of a day the price of the other one counts', () => {
		const [depot, etf] = [account('brokerage'), security()];
		const wrong = trade(depot, etf, 'buy', '2026-12-18', {
			quantity: units(1),
			price: euro(1_000)
		});
		trade(depot, etf, 'buy', '2026-12-18', { quantity: units(10), price: euro(100) });
		deleteTrade(test.db, wrong);
		expect(listPrices(test.db, etf)).toMatchObject([{ close: priceE4(1_000_000) }]);
	});

	it('a purchase does not block the real closing price of its day', () => {
		const [depot, etf] = [account('brokerage'), security()];
		trade(depot, etf, 'buy', '2026-12-18', { quantity: units(10), price: euro(100) });
		setPrice(test.db, etf, '2026-12-18', euro(110), 'auto');
		expect(position().valueCents).toBe(110_000);
	});
});

describe('reconciling a balance', () => {
	it('compares with the balance of the chosen day', () => {
		const giro = account('checking', 120_000);
		createTransaction(test.db, {
			type: 'expense',
			accountId: giro,
			date: '2026-12-15',
			amountCents: cents(20_000)
		});
		// 1.200 € on 1 December was right, the 200 € were spent later
		expect(reconcileAccount(test.db, giro, cents(120_000), '2026-12-01')).toBe(0);
		expect(cashBalances(test.db).get(giro)).toBe(100_000);
		// 1.250 € on that day: 50 € were missing, today 1.050 €
		expect(reconcileAccount(test.db, giro, cents(125_000), '2026-12-01')).toBe(5_000);
		expect(cashBalances(test.db).get(giro)).toBe(105_000);
	});

	it('a loan on the day of its valuation takes the new value', () => {
		const loan = account('loan', -1_000_000);
		setValuation(test.db, loan, TODAY, cents(-900_000), 'Brief der Bank');
		expect(reconcileAccount(test.db, loan, cents(-850_000), TODAY)).toBe(50_000);
		expect(cashBalances(test.db).get(loan)).toBe(-850_000);
		expect(listValuations(test.db, loan)).toMatchObject([
			{ valueCents: -850_000, note: 'Brief der Bank' }
		]);
	});
});

describe('budgets', () => {
	const category = (name: string, parentId: string | null = null) =>
		createCategory(test.db, { name, kind: 'expense', parentId, color: '#112233', icon: 'tag' });
	const spend = (accountId: string, categoryId: string, date: string, amount: number) =>
		createTransaction(test.db, {
			type: 'expense',
			accountId,
			date,
			amountCents: cents(amount),
			categoryId
		});

	it('a higher amount counts from now on, not for past months', () => {
		const [giro, food] = [account('checking'), category('Lebensmittel')];
		const id = createBudget(
			test.db,
			{ categoryId: food, amountCents: cents(20_000), rollover: true },
			'2026-07'
		);
		setBudgetOverride(test.db, id, '2026-09', cents(25_000));
		for (const month of ['07', '08', '09', '10', '11'])
			spend(giro, food, `2026-${month}-10`, month === '09' ? 25_000 : 20_000);
		updateBudget(test.db, id, { amountCents: cents(30_000), rollover: true }, '2026-12');
		// always spent completely, so nothing is left over: 300 € and not 800 €
		expect(budgetOverview(test.db, '2026-12', TODAY)[0]).toMatchObject({
			budgetCents: 30_000,
			carryCents: 0,
			availableCents: 30_000,
			overridden: false
		});
		expect(budgetOverview(test.db, '2026-11', TODAY)[0].budgetCents).toBe(20_000);
		// an own amount of a month stays
		expect(budgetOverview(test.db, '2026-09', TODAY)[0].budgetCents).toBe(25_000);
		expect(budgetOverview(test.db, '2027-01', TODAY)[0].budgetCents).toBe(30_000);
	});

	it('the total counts a sub-category inside its parent only once', () => {
		const giro = account('checking');
		const home = category('Wohnen');
		const power = category('Strom', home);
		const fun = category('Freizeit');
		for (const [categoryId, amount] of [
			[home, 100_000],
			[power, 10_000],
			[fun, 5_000]
		] as const)
			createBudget(test.db, { categoryId, amountCents: cents(amount), rollover: false }, '2026-12');
		spend(giro, power, TODAY, 8_000);
		spend(giro, fun, TODAY, 1_000);
		// available 1.000 + 50, spent 80 + 10, left 960
		expect(budgetTotals(budgetOverview(test.db, '2026-12', TODAY))).toEqual({
			availableCents: 105_000,
			spentCents: 9_000,
			remainingCents: 96_000
		});
	});
});

describe('loading prices', () => {
	/** Prices for every day from 2 January 2025: 100 € and 0,10 € more each day. */
	const daily = (upTo = TODAY) => {
		const days: [string, number][] = [];
		for (let day = '2025-01-02', i = 0; day <= upTo; day = addDays(day, 1), i++)
			days.push([day, Math.round((100 + i * 0.1) * 100) / 100]);
		return days;
	};
	const adapterFor = (days: [string, number][], asked: string[] = []) =>
		yahooAdapter((async (url: string) => {
			const from = new Date(Number(new URL(url).searchParams.get('period1')) * 1000);
			asked.push(from.toISOString().slice(0, 10));
			const part = days.filter(([day]) => day >= asked.at(-1)!);
			return new Response(JSON.stringify(chart('EUR', part)));
		}) as unknown as typeof fetch);

	it('closes the gap between purchases that were entered later', async () => {
		const [depot, stock] = [account('brokerage'), security('stock')];
		trade(depot, stock, 'buy', '2026-03-02', { quantity: units(10), price: euro(100) });
		trade(depot, stock, 'buy', '2026-12-01', { quantity: units(10), price: euro(130) });
		const days = daily();
		const asked: string[] = [];
		const adapter = adapterFor(days, asked);
		await fetchPricesFor(test.db, getSecurity(test.db, stock)!, adapter, TODAY);
		expect(asked).toEqual(['2026-03-02']);
		const price = days.find(([day]) => day === '2026-09-01')![1];
		expect(seriesOn('2026-09-01')).toBe(Math.round(price * 100) * 10);
		// nothing is missing any more: only the last few days are asked again
		await fetchPricesFor(test.db, getSecurity(test.db, stock)!, adapter, TODAY);
		expect(asked[1]).toBe('2026-12-15');
	});

	it('funds from the start of the year of the first purchase', async () => {
		const [depot, etf] = [account('brokerage'), security('etf')];
		trade(depot, etf, 'buy', '2025-06-02', { quantity: units(10), price: euro(100) });
		const asked: string[] = [];
		const adapter = adapterFor(daily(), asked);
		await fetchPricesFor(test.db, getSecurity(test.db, etf)!, adapter, TODAY);
		await fetchPricesFor(test.db, getSecurity(test.db, etf)!, adapter, TODAY);
		expect(asked).toEqual(['2025-01-01', '2026-12-15']);
	});

	it('loads old exchange rates when the 90 days are not enough', async () => {
		const [depot, stock] = [account('brokerage'), security('stock', 'USD')];
		trade(depot, stock, 'buy', '2026-03-02', { quantity: units(10), amountCents: cents(90_909) });
		setPrice(test.db, stock, '2026-03-02', euro(100), 'auto');
		setPrice(test.db, stock, '2026-06-01', euro(120), 'auto');
		const cube = (day: string, rate: string) =>
			`<Cube time="${day}"><Cube currency="USD" rate="${rate}"/></Cube>`;
		const asked: string[] = [];
		const history = jsonFetch({
			'eurofxref-hist-90d.xml': `<Cube>${cube('2026-12-18', '1.2')}</Cube>`,
			'eurofxref-hist.xml': `<Cube>${cube('2026-12-18', '1.2')}${cube('2026-06-01', '1.2')}${cube('2026-02-27', '1.1')}${cube('2020-01-02', '1.5')}</Cube>`,
			'eurofxref-daily.xml': ECB_XML
		});
		const fetchFn = ((url: string) => {
			asked.push(String(url).split('/').at(-1)!);
			return history(url);
		}) as unknown as typeof fetch;
		await fetchFxRates(test.db, fetchFn);
		// 10 × 120 $ ÷ 1,2 = 1.000 €
		expect(seriesOn('2026-06-10')).toBe(100_000);
		// only what is needed is stored, and the history is loaded once
		expect(
			test.db.$client.prepare('SELECT min(date) AS first, count(*) AS n FROM fx_rates').get()
		).toEqual({ first: '2026-02-27', n: 3 });
		await fetchFxRates(test.db, fetchFn);
		expect(asked).toEqual(['eurofxref-hist-90d.xml', 'eurofxref-hist.xml', 'eurofxref-daily.xml']);
	});

	it('London prices come in pence', async () => {
		const [depot, stock] = [account('brokerage'), security('stock', 'GBP')];
		setFxRate(test.db, '2026-12-17', 'GBP', 850_000);
		trade(depot, stock, 'buy', '2026-12-17', { quantity: units(100), amountCents: cents(30_000) });
		await fetchPricesFor(
			test.db,
			getSecurity(test.db, stock)!,
			yahooAdapter(jsonFetch({ chart: chart('GBp', [['2026-12-18', 255.5]]) })),
			TODAY
		);
		expect(listPrices(test.db, stock)[0].close).toBe(priceE4(25_550));
		// 100 × 2,555 £ ÷ 0,85 = 300,59 €
		expect(depotTotals(test.db).valueCents).toBe(30_059);
	});

	it('a savings plan for a new ETF gets its price', async () => {
		const [depot, etf] = [account('brokerage'), security('etf')];
		createSavingsPlan(test.db, {
			accountId: depot,
			securityId: etf,
			amountCents: cents(5_000),
			interval: 'monthly',
			dayOfMonth: 1,
			startDate: '2026-12-01',
			endDate: null,
			fundingAccountId: null,
			active: true
		});
		expect(await fetchAllPrices(test.db, adapterFor(daily()), TODAY)).toMatch(/für 1 Wertpapiere/);
		expect(runSavingsPlans(test.db, TODAY, true)).toMatchObject({ executed: 1, errors: [] });
	});
});

describe('savings plan for a security without a price', () => {
	const setup = () => {
		const [depot, etf] = [account('brokerage'), security('etf')];
		createSavingsPlan(test.db, {
			accountId: depot,
			securityId: etf,
			amountCents: cents(10_000),
			interval: 'monthly',
			dayOfMonth: 15,
			startDate: '2026-12-15',
			endDate: null,
			fundingAccountId: null,
			active: true
		});
		return etf;
	};

	it('buys with a price entered a few days after it was due', () => {
		const etf = setup();
		expect(runSavingsPlans(test.db, TODAY, true).errors[0]).toContain('Kurs vom 15.12.2026');
		setPrice(test.db, etf, TODAY, euro(50), 'manual');
		expect(runSavingsPlans(test.db, TODAY, true)).toMatchObject({ executed: 1, errors: [] });
		// 100 € / 50 € on the day it was due
		expect(position()).toMatchObject({ quantity: units(2) });
	});

	it('does not guess from a much later price but names the day', () => {
		const etf = setup();
		setPrice(test.db, etf, '2027-01-10', euro(50), 'manual');
		expect(runSavingsPlans(test.db, '2027-01-10', true)).toMatchObject({ executed: 0 });
		setPrice(test.db, etf, '2026-12-15', euro(40), 'manual');
		expect(runSavingsPlans(test.db, '2027-01-10', true)).toMatchObject({ executed: 1 });
	});
});

describe('share split', () => {
	const buyAndSplit = (splitDate: string) => {
		const [depot, stock] = [account('brokerage'), security('stock')];
		trade(depot, stock, 'buy', '2026-10-01', { quantity: units(10), price: euro(400) });
		return {
			stock,
			split: () => trade(depot, stock, 'split', splitDate, { splitRatio: '4:1' })
		};
	};

	it('without a new price the value stays: 10 × 400 = 40 × 100', () => {
		const { stock, split } = buyAndSplit('2026-12-15');
		split();
		expect(position()).toMatchObject({
			quantity: units(40),
			price: priceE4(1_000_000),
			valueCents: 400_000,
			gainCents: 0
		});
		expect(latestEurPrice(test.db, getSecurity(test.db, stock)!)?.price).toBe(priceE4(1_000_000));
		expect(depotPerformance(test.db, 'Max', TODAY).total).toMatchObject({
			gainCents: 0,
			ttwrorBp: 0
		});
		expect(seriesOn('2026-12-14')).toBe(400_000);
		expect(seriesOn('2026-12-15')).toBe(400_000);
	});

	it('prices that the source has already adjusted count four times before the split', () => {
		const { stock, split } = buyAndSplit('2026-12-01');
		// loaded after the split: 100 € all the way, although a share cost 400 € back then
		for (let day = '2026-10-02'; day <= TODAY; day = addDays(day, 1))
			setPrice(test.db, stock, day, euro(100), 'auto');
		split();
		for (const day of ['2026-10-01', '2026-10-02', '2026-11-30', '2026-12-01', TODAY])
			expect(seriesOn(day)).toBe(400_000);
		expect(depotPerformance(test.db, '6M', TODAY).total.gainCents).toBe(0);
		expect(depotPerformance(test.db, '1M', TODAY).total).toMatchObject({
			gainCents: 0,
			ttwrorBp: 0
		});
		expect(listPositions(test.db, '2026-11-15')[0].valueCents).toBe(400_000);
	});

	it('works when only the last days before the split were adjusted', () => {
		const { stock, split } = buyAndSplit('2026-12-01');
		for (let day = '2026-10-02'; day <= TODAY; day = addDays(day, 1))
			setPrice(test.db, stock, day, euro(day < '2026-11-26' ? 400 : 100), 'auto');
		split();
		for (const day of ['2026-10-02', '2026-11-25', '2026-11-26', '2026-11-30', '2026-12-01'])
			expect(seriesOn(day)).toBe(400_000);
	});

	it.each(['buy first', 'split first'])('a purchase on the day of the split: %s', (order) => {
		const [depot, stock] = [account('brokerage'), security('stock')];
		trade(depot, stock, 'buy', '2026-02-01', { quantity: units(5), price: euro(100) });
		const steps = [
			() => trade(depot, stock, 'buy', '2026-06-15', { quantity: units(10), price: euro(50) }),
			() => trade(depot, stock, 'split', '2026-06-15', { splitRatio: '2:1' })
		];
		if (order === 'split first') steps.reverse();
		for (const step of steps) step();
		// 5 × 2 + 10 = 20 shares at 50 €; the purchase is already in new shares
		expect(position()).toMatchObject({ quantity: units(20), valueCents: 100_000, gainCents: 0 });
		expect(seriesOn('2026-06-15')).toBe(100_000);
		expect(depotPerformance(test.db, 'Max', TODAY).total.gainCents).toBe(0);
		// and none of them more can be sold, on that day or later
		expect(() =>
			trade(depot, stock, 'sell', '2026-06-16', { quantity: units(21), price: euro(50) })
		).toThrow();
		trade(depot, stock, 'sell', '2026-06-16', { quantity: units(20), price: euro(60) });
		// 1.200 − 1.000 = 200 €
		expect(depotIncome(test.db, TODAY).years[0].realizedCents).toBe(20_000);
		const [tax] = loadTaxData(test.db, readTaxSettings(test.db), TODAY).securities;
		expect(tax.history.lots).toEqual([]);
		expect(tax.history.sales[0].gainCents).toBe(20_000);
	});

	it('a history that only works in the order of entry stays as it was', () => {
		const [depot, stock] = [account('brokerage'), security('stock')];
		trade(depot, stock, 'buy', '2026-02-01', { quantity: units(100), price: euro(1) });
		trade(depot, stock, 'sell', '2026-06-15', { quantity: units(50), price: euro(1) });
		// sold in old shares on the day of a merger 1:10: not possible any more …
		const merger = { splitRatio: '1:10' };
		expect(() => trade(depot, stock, 'split', '2026-06-15', merger)).toThrow(PortfolioError);
		// … but an earlier version of the app has stored it
		const id = trade(depot, stock, 'split', '2026-06-16', merger);
		test.db.update(trades).set({ date: '2026-06-15' }).where(eq(trades.id, id)).run();
		expect(position()).toMatchObject({ quantity: units(5) });
		expect(() => trade(depot, stock, 'fee', TODAY, { amountCents: cents(100) })).not.toThrow();
	});

	it('an old transfer on the day of a split keeps the same order in both depots', () => {
		const [a, b, stock] = [account('brokerage'), account('brokerage'), security('stock')];
		trade(a, stock, 'buy', '2026-01-02', { quantity: units(10), price: euro(100) });
		setPrice(test.db, stock, '2026-06-15', euro(500), 'manual');
		const move = (quantity: number) =>
			transferHolding(test.db, {
				fromAccountId: a,
				toAccountId: b,
				securityId: stock,
				date: '2026-06-15',
				quantity: units(quantity),
				note: null
			});
		// 8 of 10 old shares moved, then merged 5 into 1 in both depots (stored by an earlier version)
		move(8);
		const ratio = { splitRatio: '1:5' };
		for (const depot of [a, b]) {
			const id = trade(depot, stock, 'split', '2026-06-16', ratio);
			test.db.update(trades).set({ date: '2026-06-15' }).where(eq(trades.id, id)).run();
		}
		// 0,4 + 1,6 = 2 shares at 500 €
		const held = new Map(listPositions(test.db).map((p) => [p.accountId, p]));
		expect(held.get(a)?.quantity).toBe(parseQuantity('0,4'));
		expect(held.get(b)?.quantity).toBe(parseQuantity('1,6'));
		expect(depotTotals(test.db).valueCents).toBe(100_000);
	});

	it('all shares moved on the day of a split that only the new depot knows', () => {
		const [a, b, stock] = [account('brokerage'), account('brokerage'), security('stock')];
		trade(a, stock, 'buy', '2026-01-02', { quantity: units(10), price: euro(100) });
		transferHolding(test.db, {
			fromAccountId: a,
			toAccountId: b,
			securityId: stock,
			date: '2026-06-15',
			quantity: units(10),
			note: null
		});
		trade(b, stock, 'split', '2026-06-15', { splitRatio: '2:1' });
		// 10 old shares are 20 new ones at 50 €
		const [held] = listPositions(test.db).filter((p) => p.accountId === b);
		expect(held).toMatchObject({ quantity: units(20), valueCents: 100_000, gainCents: 0 });
		const [tax] = loadTaxData(test.db, readTaxSettings(test.db), TODAY).securities;
		expect(tax.history.lots.map((lot) => lot.quantity)).toEqual([units(20)]);
		// all of them can be sold on that day
		trade(b, stock, 'sell', '2026-06-15', { quantity: units(20), price: euro(50) });
		expect(depotTotals(test.db).valueCents).toBe(0);
	});

	it('a split after the last price leaves the older prices alone, also one in the future', () => {
		for (const date of ['2026-12-19', '2027-01-10']) {
			const [depot, stock] = [account('brokerage'), security('stock')];
			trade(depot, stock, 'buy', '2026-01-05', { quantity: units(10), price: euro(60) });
			setPrice(test.db, stock, '2026-12-01', euro(100), 'manual');
			trade(depot, stock, 'split', date, { splitRatio: '2:1' });
			expect(seriesOn('2026-01-05', [depot])).toBe(60_000);
			expect(seriesOn('2026-12-01', [depot])).toBe(100_000);
			expect(seriesOn(TODAY, [depot])).toBe(100_000);
		}
	});
});

describe('depots', () => {
	it('taxes booked on their own count in the year', () => {
		const [depot, etf] = [account('brokerage'), security()];
		trade(depot, etf, 'buy', '2026-02-02', { quantity: units(10), price: euro(100) });
		trade(depot, etf, 'dividend', '2026-05-04', {
			amountCents: cents(10_000),
			taxesCents: cents(2_500)
		});
		trade(depot, etf, 'tax', '2026-06-01', { amountCents: cents(4_000) });
		trade(depot, null, 'tax', '2026-07-01', { amountCents: cents(300) });
		// 25 + 40 + 3 = 68 €
		expect(depotIncome(test.db, TODAY).years).toEqual([
			{ year: '2026', dividendsCents: 10_000, realizedCents: 0, taxesCents: 6_800 }
		]);
	});

	it('correcting a purchase also corrects the cost moved by later transfers', () => {
		const [a, b, c] = [
			account('crypto_wallet'),
			account('crypto_wallet'),
			account('crypto_wallet')
		];
		const coin = security('crypto');
		const purchase = { quantity: units(2), price: euro(30_000) };
		const id = trade(a, coin, 'buy', '2026-03-02', purchase);
		const move = (fromAccountId: string, toAccountId: string, date: string, quantity: string) =>
			transferHolding(test.db, {
				fromAccountId,
				toAccountId,
				securityId: coin,
				date,
				quantity: parseQuantity(quantity),
				note: null
			});
		move(a, b, '2026-04-01', '1');
		move(b, c, '2026-05-01', '0,5');
		const costs = () =>
			Object.fromEntries(listPositions(test.db).map((p) => [p.accountId, p.costCents]));
		expect(costs()).toEqual({ [a]: 3_000_000, [b]: 1_500_000, [c]: 1_500_000 });
		updateTrade(
			test.db,
			id,
			input({
				accountId: a,
				securityId: coin,
				date: '2026-03-02',
				...purchase,
				price: euro(35_000)
			})
		);
		// 2 × 35.000 = 70.000 € → 35.000 / 17.500 / 17.500
		expect(costs()).toEqual({ [a]: 3_500_000, [b]: 1_750_000, [c]: 1_750_000 });
		// a purchase entered later but dated before the transfer: (70.000 + 10.000) ÷ 4 = 20.000 each
		trade(a, coin, 'buy', '2026-03-10', { quantity: units(2), price: euro(5_000) });
		expect(costs()).toEqual({ [a]: 6_000_000, [b]: 1_000_000, [c]: 1_000_000 });
	});

	it('moving a purchase to another depot is refused when a sale would be left without shares', () => {
		const [a, b, etf] = [account('brokerage'), account('brokerage'), security()];
		const bought = trade(a, etf, 'buy', '2026-12-01', {
			quantity: units(10),
			price: euro(100)
		});
		const sold = trade(a, etf, 'sell', '2026-12-02', { quantity: units(5), price: euro(100) });
		const moved = input({
			accountId: b,
			securityId: etf,
			date: '2026-12-01',
			quantity: units(10),
			price: euro(100)
		});
		expect(() => updateTrade(test.db, bought, moved)).toThrow(PortfolioError);
		expect(listPositions(test.db)).toHaveLength(1);
		deleteTrade(test.db, sold);
		updateTrade(test.db, bought, moved);
		expect(position()).toMatchObject({ accountId: b, quantity: units(10) });
	});

	it('positions of a depot deleted earlier no longer count', () => {
		const [depot, etf] = [account('brokerage'), security()];
		trade(depot, etf, 'buy', '2026-02-02', { quantity: units(10), price: euro(400) });
		test.db.$client.prepare("UPDATE accounts SET deleted_at = '2026-12-01'").run();
		expect(depotTotals(test.db).valueCents).toBe(0);
		expect(depotPerformance(test.db, 'Max', TODAY).positions).toEqual([]);
	});
});

describe('assets', () => {
	it('the newer start value wins over an older valuation', () => {
		const house = account('asset', 30_000_000, '2026-12-10');
		setValuation(test.db, house, '2026-06-01', cents(25_000_000), null);
		expect(accountValues(test.db, TODAY).get(house)).toBe(30_000_000);
		expect(seriesOn('2026-12-09')).toBe(25_000_000);
		expect(seriesOn('2026-12-10')).toBe(30_000_000);
		expect(seriesOn(TODAY)).toBe(30_000_000);
		expect(cashBalances(test.db, '2026-12-01').get(house)).toBe(25_000_000);
		// repayments and bookings from the start day on continue from there
		const giro = account('checking');
		createTransaction(test.db, {
			type: 'transfer',
			accountId: giro,
			toAccountId: house,
			date: '2026-12-10',
			amountCents: cents(100_000)
		});
		expect(accountValues(test.db, TODAY).get(house)).toBe(30_100_000);
		expect(seriesOn(TODAY, [house])).toBe(30_100_000);
	});

	it('an asset without any price shows the same value now and in the history', () => {
		const [giro, gold] = [account('checking'), account('asset', 100_000)];
		savePriceLink(test.db, gold, {
			source: 'gold',
			ticker: null,
			currency: 'USD',
			quantity: units(1),
			unit: 'oz',
			priceUnit: 'oz',
			finenessE4: null,
			premiumBp: 0
		});
		expect(getPriceLink(test.db, gold)).not.toBeNull();
		createTransaction(test.db, {
			type: 'transfer',
			accountId: giro,
			toAccountId: gold,
			date: '2026-12-10',
			amountCents: cents(50_000)
		});
		expect(accountValues(test.db, TODAY).get(gold)).toBe(150_000);
		expect(seriesOn(TODAY, [gold])).toBe(150_000);
	});
});

describe('messages, daily sums and corrections', () => {
	it('orders booked at night are in the message of the morning', () => {
		const giro = account('checking');
		createRecurring(test.db, {
			name: 'Miete',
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
		});
		runRecurring(test.db, TODAY, true);
		// 00:15 in Germany is 23:15 UTC of the day before
		test.db.update(transactions).set({ createdAt: '2026-12-19T23:15:00.000Z' }).run();
		expect(recurringNotifications(test.db, TODAY)).toHaveLength(1);
		// entered the evening before: not new today
		test.db.update(transactions).set({ createdAt: '2026-12-19T22:59:00.000Z' }).run();
		expect(recurringNotifications(test.db, TODAY)).toHaveLength(0);
	});

	it('the sum of a day counts all its bookings, not only the loaded ones', () => {
		const giro = account('checking');
		for (let i = 0; i < 12; i++)
			createTransaction(test.db, {
				type: i === 0 ? 'income' : 'expense',
				accountId: giro,
				date: TODAY,
				amountCents: cents(100)
			});
		// + 1 − 11 = −10 €
		expect(dayTotal(test.db, {}, TODAY)).toBe(-1_000);
		expect(dayTotal(test.db, { type: 'income' }, TODAY)).toBe(100);
		expect(dayTotal(test.db, { to: '2026-12-01' }, TODAY)).toBe(0);
	});

	it('a purchase can be corrected when everything was sold on the same day', async () => {
		const [depot, etf] = [account('brokerage'), security()];
		const base = { accountId: depot, securityId: etf, date: '2026-12-01' };
		const id = trade(depot, etf, 'buy', '2026-12-01', { quantity: units(10), price: euro(30) });
		// on the same day the time of entry decides, and that needs to differ
		await new Promise((resolve) => setTimeout(resolve, 2));
		trade(depot, etf, 'sell', '2026-12-01', { quantity: units(10), price: euro(31) });
		updateTrade(test.db, id, input({ ...base, quantity: units(10), price: euro(29) }));
		// 310 − 290 = 20 €
		expect(position().realizedCents as Cents).toBe(2_000);
		expect(() =>
			updateTrade(test.db, id, input({ ...base, quantity: units(9), price: euro(29) }))
		).toThrow(PortfolioError);
	});
});
