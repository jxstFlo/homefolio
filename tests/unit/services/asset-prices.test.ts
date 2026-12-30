import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { snapshots } from '../../../src/lib/db/schema.ts';
import { rangeChange } from '../../../src/lib/domain/networth.ts';
import { cents, fromMicro, priceE4, units } from '../../../src/lib/money/index.ts';
import { yahooAdapter } from '../../../src/lib/prices/yahoo.ts';
import { parsePriceLink } from '../../../src/lib/server/account-form.ts';
import {
	createAccount,
	getAccount,
	setValuation,
	updateAccount
} from '../../../src/lib/server/services/accounts.ts';
import {
	ensurePriceSecurity,
	getPriceLink,
	linkedValues,
	previewPrices,
	savePriceLink,
	type PriceLinkInput
} from '../../../src/lib/server/services/asset-prices.ts';
import { netWorthHistory } from '../../../src/lib/server/services/changes.ts';
import { accountValues } from '../../../src/lib/server/services/networth.ts';
import {
	createSecurity,
	listSecurities,
	setFxRate,
	setPrice
} from '../../../src/lib/server/services/portfolio.ts';
import {
	fetchAllPrices,
	refreshLinkedPrices
} from '../../../src/lib/server/services/price-fetch.ts';
import { rebuildSnapshots } from '../../../src/lib/server/services/snapshots.ts';
import { inLanguage } from '../../../src/lib/server/language.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';
import { ECB_HISTORY_XML, jsonFetch, YAHOO_CHART } from '../../fixtures/market.ts';

let test: TestDb;
let gold: string;

const goldCoins: PriceLinkInput = {
	source: 'gold',
	ticker: null,
	currency: 'USD',
	quantity: fromMicro(2_000_000), // 2 Unzen
	unit: 'oz',
	priceUnit: 'oz',
	finenessE4: 9167, // Krugerrand
	premiumBp: 0
};

beforeEach(() => {
	test = createTestDb();
	gold = createAccount(test.db, {
		name: 'Krugerrand',
		bankId: null,
		type: 'asset',
		openingBalanceCents: cents(450_000),
		openingDate: '2026-11-25',
		includeInNetWorth: true
	});
});
afterEach(() => test.cleanup());

const goldSecurity = () => getPriceLink(test.db, gold)!.securityId;

describe('price link of an asset', () => {
	it('one shared price security per metal, hidden from the depot', () => {
		savePriceLink(test.db, gold, goldCoins);
		const other = createAccount(test.db, {
			name: 'Barren',
			bankId: null,
			type: 'asset',
			openingBalanceCents: cents(0),
			openingDate: '2026-11-25',
			includeInNetWorth: true
		});
		savePriceLink(test.db, other, { ...goldCoins, unit: 'g', quantity: fromMicro(1e8) });
		expect(getPriceLink(test.db, other)!.securityId).toBe(goldSecurity());
		expect(getPriceLink(test.db, gold)).toMatchObject({ symbol: 'GC=F', currency: 'USD' });
		expect(listSecurities(test.db).map((s) => s.name)).toEqual([]);
		expect(listSecurities(test.db, { includePriceOnly: true }).map((s) => s.name)).toEqual([
			'Gold (Preis je Unze)'
		]);
	});

	it('a ticker reuses the security of the depot with the same ticker and currency', () => {
		const etc = createSecurity(test.db, {
			name: 'Gold-ETC',
			isin: null,
			symbol: '4GLD.DE',
			kind: 'commodity',
			currency: 'EUR',
			priceFetch: true
		});
		expect(ensurePriceSecurity(test.db, 'ticker', '4gld.de', 'EUR')).toBe(etc);
		expect(ensurePriceSecurity(test.db, 'ticker', '4GLD.DE', 'USD')).not.toBe(etc);
	});

	it('back to a fixed value removes the link', () => {
		savePriceLink(test.db, gold, goldCoins);
		savePriceLink(test.db, gold, null);
		expect(getPriceLink(test.db, gold)).toBeNull();
	});
});

describe('value of a linked asset', () => {
	beforeEach(() => {
		savePriceLink(test.db, gold, goldCoins);
		// 2.700 USD / 1,08 = 2.500 €; 2.754 USD / 1,02 = 2.700 €
		setPrice(test.db, goldSecurity(), '2026-11-26', priceE4(27_000_000), 'auto');
		setPrice(test.db, goldSecurity(), '2026-11-28', priceE4(27_540_000), 'auto');
		setFxRate(test.db, '2026-11-26', 'USD', 1_080_000);
		setFxRate(test.db, '2026-11-28', 'USD', 1_020_000);
	});

	it('follows the latest price, converted from USD', () => {
		// 2 × 0,9167 × 2.700 € = 4.950,18 €
		const value = linkedValues(test.db, '2026-11-30').get(gold)!;
		expect(value.valueCents).toBe(495_018);
		expect(value.basis).toBe('price');
		expect(value.price).toEqual({ priceEur: priceE4(27_000_000), date: '2026-11-28' });
		expect(accountValues(test.db, '2026-11-30').get(gold)).toBe(495_018);
	});

	it('a manual valuation wins for its own day only', () => {
		setValuation(test.db, gold, '2026-11-30', cents(480_000), null);
		expect(linkedValues(test.db, '2026-11-30').get(gold)).toMatchObject({
			valueCents: 480_000,
			basis: 'manual'
		});
		expect(linkedValues(test.db, '2026-12-01').get(gold)!.valueCents).toBe(495_018);
	});

	it('a manual price wins over the fetched one of the same day', () => {
		setPrice(test.db, goldSecurity(), '2026-11-28', priceE4(28_560_000), 'manual');
		setPrice(test.db, goldSecurity(), '2026-11-28', priceE4(27_540_000), 'auto');
		// 2.856 / 1,02 = 2.800 € × 2 × 0,9167 = 5.133,52 €
		expect(linkedValues(test.db, '2026-11-30').get(gold)!.valueCents).toBe(513_352);
	});

	it('the history uses the daily prices and the manual valuation of its day', () => {
		setValuation(test.db, gold, '2026-11-27', cents(470_000), null);
		rebuildSnapshots(test.db, '2026-11-29');
		const day = (date: string) =>
			test.db
				.select({ value: snapshots.valueCents })
				.from(snapshots)
				.where(and(eq(snapshots.accountId, gold), eq(snapshots.date, date)))
				.get()?.value;
		expect(day('2026-11-25')).toBe(450_000); // before the first price: start value
		expect(day('2026-11-26')).toBe(458_350); // 2 × 0,9167 × 2.500
		expect(day('2026-11-27')).toBe(470_000); // manual valuation of that day
		expect(day('2026-11-28')).toBe(495_018); // 2 × 0,9167 × 2.700
		expect(day('2026-11-29')).toBe(495_018); // weekend: last price
	});

	it('the form preview knows the latest metal price in EUR', () => {
		expect(previewPrices(test.db, '2026-11-30').metals.gold).toEqual({
			priceEur: priceE4(27_000_000),
			date: '2026-11-28'
		});
	});

	it('without a price the asset keeps its fixed value', () => {
		const other = createAccount(test.db, {
			name: 'Silber',
			bankId: null,
			type: 'asset',
			openingBalanceCents: cents(10_000),
			openingDate: '2026-11-25',
			includeInNetWorth: true
		});
		savePriceLink(test.db, other, { ...goldCoins, source: 'silver' });
		expect(linkedValues(test.db, '2026-11-30').has(other)).toBe(false);
		expect(accountValues(test.db, '2026-11-30').get(other)).toBe(10_000);
		updateAccount(test.db, other, {
			name: 'Silber',
			bankId: null,
			type: 'asset',
			openingBalanceCents: cents(12_000),
			openingDate: '2026-11-25',
			includeInNetWorth: true
		});
		expect(accountValues(test.db, '2026-11-30').get(other)).toBe(12_000);
	});
});

describe('price fetch', () => {
	it('also loads the prices of linked tickers that are not in the depot', async () => {
		savePriceLink(test.db, gold, {
			...goldCoins,
			source: 'ticker',
			ticker: 'TEST.DE',
			currency: 'EUR',
			unit: 'piece',
			priceUnit: 'piece',
			finenessE4: null
		});
		const adapter = yahooAdapter(jsonFetch({ '/v8/finance/chart/TEST.DE': YAHOO_CHART }));
		expect(await fetchAllPrices(test.db, adapter, '2026-11-14')).toBe(
			'2 Kurse für 1 Wertpapiere gespeichert'
		);
	});

	it('right after linking: rates of the last days and the metal price', async () => {
		savePriceLink(test.db, gold, goldCoins);
		const usdChart = {
			chart: {
				result: [{ ...YAHOO_CHART.chart.result[0], meta: { currency: 'USD', gmtoffset: 0 } }],
				error: null
			}
		};
		await refreshLinkedPrices(
			test.db,
			'2026-11-14',
			yahooAdapter(
				jsonFetch({ '/v8/finance/chart/GC%3DF': usdChart, '/v8/finance/chart/GC=F': usdChart })
			),
			jsonFetch({ 'eurofxref-hist-90d.xml': ECB_HISTORY_XML })
		);
		// 103,1235 USD / 1,0812 = 95,3787 € × 2 × 0,9167 = 174,87 €
		expect(linkedValues(test.db, '2026-11-14').get(gold)!.valueCents).toBe(17_487);
	});

	it('gold bought long ago: prices and rates from its first day on, and no gain', async () => {
		const day = (date: string) => Date.parse(date) / 1000;
		const chart = (closes: [string, number][]) => ({
			chart: {
				result: [
					{
						meta: { currency: 'USD', gmtoffset: 0 },
						timestamp: closes.map(([date]) => day(date)),
						indicators: { quote: [{ close: closes.map(([, close]) => close) }] }
					}
				],
				error: null
			}
		});
		const all = chart([
			['2025-06-30', 2000],
			['2026-11-13', 2400]
		]);
		const asked: string[] = [];
		const cube = (date: string) => `<Cube time="${date}"><Cube currency="USD" rate="1.0"/></Cube>`;
		const answers = jsonFetch({
			'/v8/finance/chart/GC%3DF': all,
			'/v8/finance/chart/GC=F': all,
			'eurofxref-hist-90d.xml': `<Cube>${cube('2026-11-13')}</Cube>`,
			'eurofxref-hist.xml': `<Cube>${cube('2026-11-13')}${cube('2025-06-30')}</Cube>`,
			'eurofxref-daily.xml': `<Cube>${cube('2026-11-13')}</Cube>`
		});
		const fetchFn = ((url: string) => {
			const start = /period1=(\d+)/.exec(String(url))?.[1];
			if (start) asked.push(new Date(Number(start) * 1000).toISOString().slice(0, 10));
			return answers(url);
		}) as unknown as typeof fetch;
		updateAccount(test.db, gold, {
			...getAccount(test.db, gold)!,
			openingBalanceCents: cents(0),
			openingDate: '2025-05-01'
		});
		savePriceLink(test.db, gold, {
			...goldCoins,
			quantity: units(2),
			unit: 'oz',
			finenessE4: null
		});
		const refresh = () =>
			refreshLinkedPrices(test.db, '2026-11-14', yahooAdapter(fetchFn), fetchFn);
		await refresh();
		expect(linkedValues(test.db, '2026-11-14').get(gold)!.valueCents).toBe(480_000);
		const { points, outside } = netWorthHistory(test.db, '2026-11-14');
		// 2 × (2.400 € − 2.000 €) = 800 €
		expect(rangeChange(points, 'Max', '2026-11-14', outside)?.changeCents).toBe(80_000);
		// the source has nothing older: only the gap is asked for again, not the first day
		await refresh();
		expect(asked).toEqual(['2025-04-26', '2025-06-30']);
	});

	it('errors of the immediate fetch do not reach the form', async () => {
		savePriceLink(test.db, gold, goldCoins);
		await expect(
			refreshLinkedPrices(test.db, '2026-11-14', yahooAdapter(jsonFetch({})), jsonFetch({}))
		).resolves.toBeUndefined();
	});
});

describe('form input', () => {
	const form = (extra: Record<string, string>) =>
		parsePriceLink({
			valuation: 'price',
			priceSource: 'gold',
			quantity: '100',
			unit: 'g',
			fineness: '999,9',
			premium: '',
			...extra
		});

	it('fixed value: no link', () => {
		expect(parsePriceLink({ valuation: 'fixed' })).toEqual({ link: null });
	});

	it('gold bar of 100 g, 999,9', () => {
		expect(form({})).toEqual({
			link: {
				source: 'gold',
				ticker: null,
				currency: 'USD',
				quantity: fromMicro(100_000_000),
				unit: 'g',
				priceUnit: 'oz',
				finenessE4: 9999,
				premiumBp: 0
			}
		});
	});

	it('ticker per piece with a premium', () => {
		expect(
			form({
				priceSource: 'ticker',
				ticker: '4gld.de',
				tickerCurrency: 'EUR',
				priceUnit: 'piece',
				unit: 'piece',
				quantity: '10',
				fineness: '',
				premium: '2,5'
			})
		).toEqual({
			link: {
				source: 'ticker',
				ticker: '4GLD.DE',
				currency: 'EUR',
				quantity: fromMicro(10_000_000),
				unit: 'piece',
				priceUnit: 'piece',
				finenessE4: null,
				premiumBp: 250
			}
		});
	});

	it('asks back when a premium typed in English could mean two things', () => {
		inLanguage('en', () => {
			const premium = (text: string) => form({ premium: text });
			expect(premium('1,125 %')).toEqual({
				errors: { premium: 'Do you mean 1125 or 1.125? Please write it without a comma.' }
			});
			expect(premium('2,5')).toMatchObject({ link: { premiumBp: 250 } });
			expect(premium('2.5')).toMatchObject({ link: { premiumBp: 250 } });
		});
		expect(form({ premium: '2,5' })).toMatchObject({ link: { premiumBp: 250 } });
	});

	it('explains what is wrong', () => {
		expect(form({ unit: 'piece', quantity: '0', fineness: '1200', premium: 'x' })).toEqual({
			errors: {
				quantity: 'Bitte eine Menge größer als 0 eingeben, z. B. 2 oder 0,5.',
				unit: 'Edelmetalle werden gewogen – bitte Unze, Gramm oder Kilogramm wählen.',
				fineness: 'Feingehalt in Promille, z. B. 999,9 oder 585.',
				premium: 'Bitte einen Prozentwert eingeben, z. B. 3 oder -2.'
			}
		});
		expect(form({ priceSource: 'ticker', ticker: '' })).toMatchObject({
			errors: { ticker: expect.stringContaining('Ticker') }
		});
	});
});
