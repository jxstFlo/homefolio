import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { INDEX_DATA_AS_OF } from '../../../src/lib/data/indices.ts';
import { NO_DATA } from '../../../src/lib/domain/look-through.ts';
import { ISHARES_PRODUCT_LIST, parseIsharesCsv } from '../../../src/lib/fund-data/ishares.ts';
import { compositionFromFile, type FundDataAdapter } from '../../../src/lib/fund-data/types.ts';
import { cents, parseQuantity, priceE4 } from '../../../src/lib/money/index.ts';
import { createAccount } from '../../../src/lib/server/services/accounts.ts';
import { setWeights } from '../../../src/lib/server/services/analysis.ts';
import {
	getStoredComposition,
	portfolioLookThrough,
	refreshFundData,
	saveComposition,
	securityComposition,
	setIndexKey,
	summarizeRefresh
} from '../../../src/lib/server/services/fund-data.ts';
import {
	createSecurity,
	createTrade,
	getSecurity,
	setPrice
} from '../../../src/lib/server/services/portfolio.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
let depot: string;
let wallet: string;
let etf: string;
let share: string;
let btc: string;

const csv = fs.readFileSync('tests/fixtures/fund-data/ishares-de.csv', 'utf8');
const TODAY = '2026-12-03';

function account(name: string, type: 'brokerage' | 'crypto_wallet' | 'asset', openingCents = 0) {
	return createAccount(test.db, {
		name,
		bankId: null,
		type,
		openingBalanceCents: cents(openingCents),
		openingDate: '2026-01-01',
		includeInNetWorth: true
	});
}

function buy(accountId: string, securityId: string, quantity: string, amountCents: number) {
	createTrade(test.db, {
		accountId,
		securityId,
		type: 'buy',
		date: '2026-06-01',
		quantity: parseQuantity(quantity)!,
		price: null,
		amountCents: cents(amountCents),
		feesCents: cents(0),
		taxesCents: cents(0),
		splitRatio: null,
		note: null,
		cashAccountId: null
	});
}

const security = (name: string, isin: string | null, kind: 'etf' | 'stock' | 'crypto') =>
	createSecurity(test.db, { name, isin, symbol: null, kind, currency: 'EUR', priceFetch: false });

beforeEach(() => {
	test = createTestDb();
	depot = account('Depot', 'brokerage');
	wallet = account('Wallet', 'crypto_wallet');
	etf = security('iShares Beispiel MSCI World UCITS ETF', 'IE000EXAMPL1', 'etf');
	share = security('Alpha Software', 'US00ALPHA004', 'stock');
	btc = security('Bitcoin', null, 'crypto');
	// ETF 10 000 €, share 1 000 €, Bitcoin 1 000 €, classic car 8 000 € → 20 000 €
	buy(depot, etf, '100', 1_000_000);
	buy(depot, share, '10', 100_000);
	buy(wallet, btc, '0,01', 100_000);
	setPrice(test.db, etf, '2026-12-01', priceE4(1_000_000), 'manual');
	setPrice(test.db, share, '2026-12-01', priceE4(1_000_000), 'manual');
	setPrice(test.db, btc, '2026-12-01', priceE4(1_000_000_000), 'manual');
	account('Oldtimer', 'asset', 800_000);
});
afterEach(() => test.cleanup());

const composition = () => securityComposition(test.db, getSecurity(test.db, etf)!);

describe('sources of a fund', () => {
	it('falls back to the bundled index data, recognised by name', () => {
		const result = composition();
		expect(result.index?.key).toBe('msci-world');
		expect(result.indexChosen).toBe(false);
		expect(result.dimensions.country).toMatchObject({ source: 'index', asOf: INDEX_DATA_AS_OF });
		expect(result.dimensions.country?.weights.get('USA')).toBe(719_000);
		// regions and currencies follow from the countries
		expect(result.dimensions.region?.weights.get('Nordamerika')).toBe(751_000);
		expect(result.dimensions.currency?.weights.get('USD')).toBe(719_000);
		expect(result.dimensions.asset_class?.weights).toEqual(new Map([['Aktien', 1_000_000]]));
	});

	it('provider data beats the index, your own figures beat both', () => {
		saveComposition(test.db, etf, 'ishares', compositionFromFile(parseIsharesCsv(csv)));
		expect(composition().dimensions.country).toMatchObject({ source: 'provider', asOf: TODAY });
		expect(composition().dimensions.country?.weights.get('USA')).toBe(400_000);
		expect(composition().holdings[0]).toMatchObject({
			name: 'ALPHA SOFTWARE INC',
			weightPpm: 392_000
		});

		// own countries ("Vereinigte Staaten" is matched to "USA"), regions follow from them
		setWeights(test.db, etf, 'country', [
			{ key: 'Vereinigte Staaten', weightBp: 6_000 },
			{ key: 'Japan', weightBp: 4_000 }
		]);
		const result = composition();
		expect(result.dimensions.country).toMatchObject({ source: 'manual', asOf: null });
		expect(result.dimensions.country?.weights).toEqual(
			new Map([
				['USA', 600_000],
				['Japan', 400_000]
			])
		);
		expect(result.dimensions.region).toMatchObject({ source: 'derived' });
		expect(result.dimensions.region?.weights).toEqual(
			new Map([
				['Nordamerika', 600_000],
				['Pazifik', 400_000]
			])
		);
		// the other dimensions still come from the provider
		expect(result.dimensions.sector?.source).toBe('provider');
	});

	it('an index chosen by hand wins over the recognised one, "none" switches it off', () => {
		setIndexKey(test.db, etf, 'sp500');
		expect(composition().index?.key).toBe('sp500');
		expect(composition().indexChosen).toBe(true);
		expect(composition().dimensions.country?.weights).toEqual(new Map([['USA', 1_000_000]]));
		setIndexKey(test.db, etf, 'none');
		expect(composition().index).toBeNull();
		expect(composition().dimensions).toEqual({});
		expect(() => setIndexKey(test.db, etf, 'gibt-es-nicht')).toThrow();
	});

	it('shares are described by their kind', () => {
		const result = securityComposition(test.db, getSecurity(test.db, share)!);
		expect(result.dimensions.asset_class).toMatchObject({ source: 'kind' });
		expect(result.dimensions.currency?.weights).toEqual(new Map([['EUR', 1_000_000]]));
		expect(result.dimensions.country).toBeUndefined();
	});
});

describe('refreshFundData', () => {
	it('loads held funds with ISIN – only ISIN and name reach the adapter', async () => {
		security('iShares Nicht gehalten ETF', 'IE000EXAMPL9', 'etf');
		const noIsin = security('iShares ohne ISIN ETF', null, 'etf');
		buy(depot, noIsin, '1', 1_000);
		const seen: unknown[] = [];
		const adapter: FundDataAdapter = {
			id: 'test',
			label: 'Test',
			supports: () => true,
			fetch: async (fund) => {
				seen.push(fund);
				return parseIsharesCsv(csv);
			}
		};
		const result = await refreshFundData(test.db, {
			adapters: [adapter],
			now: new Date('2026-12-03T05:00:00Z')
		});
		expect(seen).toEqual([{ isin: 'IE000EXAMPL1', name: 'iShares Beispiel MSCI World UCITS ETF' }]);
		expect(result).toEqual({
			updated: ['iShares Beispiel MSCI World UCITS ETF'],
			failed: [],
			skipped: ['iShares ohne ISIN ETF']
		});
		expect(getStoredComposition(test.db, etf)).toMatchObject({
			provider: 'test',
			asOf: TODAY,
			fetchedAt: '2026-12-03T05:00:00.000Z',
			lastError: null
		});
	});

	it('keeps the last data when a download fails', async () => {
		const ok: FundDataAdapter = {
			id: 'test',
			label: 'Test',
			supports: () => true,
			fetch: async () => parseIsharesCsv(csv)
		};
		const broken: FundDataAdapter = {
			...ok,
			fetch: async () => {
				throw new Error('HTTP 503');
			}
		};
		await refreshFundData(test.db, { adapters: [ok] });
		const result = await refreshFundData(test.db, {
			adapters: [broken],
			now: new Date('2027-01-02T04:20:00Z')
		});
		expect(result.failed).toEqual([
			{ name: 'iShares Beispiel MSCI World UCITS ETF', error: 'HTTP 503' }
		]);
		const stored = getStoredComposition(test.db, etf)!;
		expect(stored).toMatchObject({
			asOf: TODAY,
			lastError: 'HTTP 503',
			lastErrorAt: '2027-01-02T04:20:00.000Z'
		});
		expect(stored.holdings).toHaveLength(5);
		expect(composition().dimensions.country?.source).toBe('provider');
	});

	it('a first failed download leaves the index data in use', async () => {
		const broken: FundDataAdapter = {
			id: 'test',
			label: 'Test',
			supports: () => true,
			fetch: async () => {
				throw new Error('nicht erreichbar');
			}
		};
		await refreshFundData(test.db, { adapters: [broken] });
		expect(getStoredComposition(test.db, etf)).toMatchObject({
			asOf: null,
			lastError: 'nicht erreichbar'
		});
		expect(composition().dimensions.country?.source).toBe('index');
	});
});

describe('a whole run', () => {
	const products = JSON.stringify({
		1: { isin: 'IE000EXAMPL1', productPageUrl: '/de/privatanleger/de/produkte/1/a' },
		2: { isin: 'IE000EXAMPL2', productPageUrl: '/de/privatanleger/de/produkte/2/b' }
	});

	it('loads the product list of iShares only once', async () => {
		buy(depot, security('iShares Zwei', 'IE000EXAMPL2', 'etf'), '1', 1_000);
		const requests: string[] = [];
		const result = await refreshFundData(test.db, {
			fetchFn: async (url) => {
				requests.push(String(url));
				return new Response(String(url) === ISHARES_PRODUCT_LIST ? products : csv);
			}
		});
		expect(result.updated).toHaveLength(2);
		expect(requests.filter((url) => url === ISHARES_PRODUCT_LIST)).toHaveLength(1);
		expect(requests).toHaveLength(3);
	});

	it('keeps the last data when only half of the file arrives', async () => {
		const answer = (file: string) => async (url: unknown) =>
			new Response(String(url) === ISHARES_PRODUCT_LIST ? products : file);
		await refreshFundData(test.db, { fetchFn: answer(csv) });
		const half = csv.split(/\r?\n/).slice(0, 7).join('\n');
		const result = await refreshFundData(test.db, { fetchFn: answer(half) });
		expect(result.failed[0].error).toMatch(/unvollständig/);
		expect(composition().dimensions.country?.weights.get('USA')).toBe(400_000);
	});

	it('counts as failed when not a single ETF could be loaded', () => {
		const failed = [{ name: 'A', error: 'iShares ist gerade nicht erreichbar' }];
		expect(() => summarizeRefresh({ updated: [], failed, skipped: [] })).toThrow(
			'0 ETF aktualisiert · 1 fehlgeschlagen (A: iShares ist gerade nicht erreichbar)'
		);
		expect(summarizeRefresh({ updated: ['B'], failed, skipped: [] })).toMatch(/^1 ETF/);
		expect(summarizeRefresh({ updated: [], failed: [], skipped: ['C'] })).toMatch(/ohne passenden/);
	});
});

describe('portfolioLookThrough', () => {
	beforeEach(() => {
		saveComposition(test.db, etf, 'ishares', compositionFromFile(parseIsharesCsv(csv)));
	});

	it('splits the securities by country, coins and assets are named apart', () => {
		const result = portfolioLookThrough(test.db, TODAY);
		expect(result.totalCents).toBe(2_000_000);
		// ETF 10 000 €: USA 40 %, Germany 20 %, UK 15 %, Japan 15 %, Canada 10 %; share without
		// country. Base 11 000 €: USA 4 000 € = 36,36 %, … (shares add up to exactly 100 %)
		expect(result.dimensions.country).toEqual([
			{ key: 'USA', valueCents: 400_000, shareBp: 3_636 },
			{ key: 'Deutschland', valueCents: 200_000, shareBp: 1_818 },
			{ key: 'Japan', valueCents: 150_000, shareBp: 1_364 },
			{ key: 'Vereinigtes Königreich', valueCents: 150_000, shareBp: 1_364 },
			{ key: 'Kanada', valueCents: 100_000, shareBp: 909 },
			{ key: NO_DATA, valueCents: 100_000, shareBp: 909 }
		]);
		// Bitcoin 1 000 € and the classic car 8 000 € have no country
		expect(result.excludedCents.country).toBe(900_000);
		expect(result.excludedCents.asset_class).toBe(0);
	});

	it('splits by asset class', () => {
		// shares 9 800 € (ETF) + 1 000 € (share) = 10 800 €; cash 200 €; Bitcoin 1 000 €; car 8 000 €
		expect(portfolioLookThrough(test.db, TODAY).dimensions.asset_class).toEqual([
			{ key: 'Aktien', valueCents: 1_080_000, shareBp: 5_400 },
			{ key: 'Sachwerte', valueCents: 800_000, shareBp: 4_000 },
			{ key: 'Krypto', valueCents: 100_000, shareBp: 500 },
			{ key: 'Liquidität', valueCents: 20_000, shareBp: 100 }
		]);
	});

	it('lists the largest single positions across funds and shares', () => {
		const result = portfolioLookThrough(test.db, TODAY);
		// base: securities and coins = 12 000 €. Alpha: 39,2 % of 10 000 € + 1 000 € directly
		// = 4 920 € = 41 %; Beta Bank 1 960 € = 16,33 %
		expect(result.depotCents).toBe(1_200_000);
		expect(result.top.slice(0, 2)).toEqual([
			{
				name: 'ALPHA SOFTWARE INC',
				isin: 'US00ALPHA004',
				valueCents: 492_000,
				shareBp: 4_100,
				sources: 2
			},
			{
				name: 'BETA BANK AG',
				isin: 'DE0000BETA05',
				valueCents: 196_000,
				shareBp: 1_633,
				sources: 1
			}
		]);
	});

	it('can be limited to one depot', () => {
		// Depot: ETF 10 000 € + share 1 000 €; without the wallet and the classic car.
		// Shares 9 800 € (ETF) + 1 000 € = 10 800 € = 98,18 %, cash 200 € = 1,82 %
		const result = portfolioLookThrough(test.db, TODAY, depot);
		expect(result.totalCents).toBe(1_100_000);
		expect(result.dimensions.asset_class).toEqual([
			{ key: 'Aktien', valueCents: 1_080_000, shareBp: 9_818 },
			{ key: 'Liquidität', valueCents: 20_000, shareBp: 182 }
		]);
		expect(result.excludedCents.country).toBe(0);

		const coins = portfolioLookThrough(test.db, TODAY, wallet);
		expect(coins.totalCents).toBe(100_000);
		expect(coins.funds).toEqual([]);
	});

	it('reports source, date and age of the data per fund', () => {
		expect(portfolioLookThrough(test.db, TODAY).funds).toEqual([
			{
				securityId: etf,
				name: 'iShares Beispiel MSCI World UCITS ETF',
				source: 'provider',
				asOf: TODAY,
				stale: false,
				missing: [],
				lastError: null
			}
		]);
		expect(portfolioLookThrough(test.db, '2027-03-04').funds[0].stale).toBe(true);
	});

	it('index data always carries its date', () => {
		test.db.$client.prepare('delete from fund_compositions').run();
		const fund = portfolioLookThrough(test.db, TODAY).funds[0];
		expect(fund).toMatchObject({ source: 'index', asOf: INDEX_DATA_AS_OF, stale: true });
		// no provider data: no single positions from funds, only the share itself
		expect(portfolioLookThrough(test.db, TODAY).top).toEqual([]);
	});
});
