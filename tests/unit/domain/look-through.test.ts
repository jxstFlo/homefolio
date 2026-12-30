import { describe, expect, it } from 'vitest';
import { indexByKey, INDICES, matchIndex } from '../../../src/lib/data/indices.ts';
import {
	canonicalAssetClass,
	canonicalCountry,
	canonicalSector,
	currencyOf,
	regionOf
} from '../../../src/lib/domain/geo.ts';
import {
	currenciesFromCountries,
	isStale,
	lookThrough,
	NO_DATA,
	normalize,
	NOT_APPLICABLE,
	OTHERS,
	regionsFromCountries,
	splitInteger,
	topHoldings
} from '../../../src/lib/domain/look-through.ts';

describe('geo names', () => {
	it('maps the spellings of providers to one name', () => {
		expect(canonicalCountry('United States')).toBe('USA');
		expect(canonicalCountry('Vereinigte Staaten')).toBe('USA');
		expect(canonicalCountry('  germany ')).toBe('Deutschland');
		expect(canonicalCountry('Atlantis')).toBe('Atlantis');
		expect(canonicalSector('Information Technology')).toBe('Informationstechnologie');
		expect(canonicalSector('Gesundheitsversorgung')).toBe('Gesundheit');
		expect(canonicalSector('Cash und/oder Derivate')).toBe('Liquidität');
		expect(canonicalAssetClass('Equity')).toBe('Aktien');
		expect(canonicalAssetClass('Fixed Income')).toBe('Anleihen');
	});

	it('knows region and currency of a country', () => {
		expect(regionOf('USA')).toBe('Nordamerika');
		expect(regionOf('Japan')).toBe('Pazifik');
		expect(regionOf('China')).toBe('Schwellenländer');
		expect(regionOf('Atlantis')).toBe('Sonstige');
		expect(currencyOf('Frankreich')).toBe('EUR');
		expect(currencyOf('Atlantis')).toBeNull();
	});
});

describe('normalize and splitInteger', () => {
	it('scales weights to millionths that add up exactly', () => {
		// 1/3 each: 333 333,33 → the first gets the rounding remainder
		expect([
			...normalize([
				['A', 1],
				['B', 1],
				['C', 1]
			])
		]).toEqual([
			['A', 333_334],
			['B', 333_333],
			['C', 333_333]
		]);
		// equal keys merge, zero and negative weights drop
		expect([
			...normalize([
				['A', 6_000],
				['B', 2_500],
				['A', 1_500],
				['C', 0],
				['D', -500]
			])
		]).toEqual([
			['A', 750_000],
			['B', 250_000]
		]);
		expect(normalize([])).toEqual(new Map());
	});

	it('splits cents without losing one', () => {
		// 100,00 € in thirds: 33,34 + 33,33 + 33,33
		expect(
			splitInteger(10_000, [
				['A', 1],
				['B', 1],
				['C', 1]
			])
		).toEqual([
			['A', 3_334],
			['B', 3_333],
			['C', 3_333]
		]);
		// 10,01 € at 70/30: 7,007 → 7,01 and 3,003 → 3,00
		expect(
			splitInteger(1_001, [
				['A', 700_000],
				['B', 300_000]
			])
		).toEqual([
			['A', 701],
			['B', 300]
		]);
		expect(
			splitInteger(-100, [
				['A', 1],
				['B', 1]
			])
		).toEqual([
			['A', -50],
			['B', -50]
		]);
		expect(() => splitInteger(100, [['A', 0.5]])).toThrow(TypeError);
	});
});

describe('regions and currencies from countries', () => {
	it('adds up the countries of a region', () => {
		const countries = normalize([
			['USA', 60],
			['Kanada', 10],
			['Deutschland', 20],
			['Japan', 10]
		]);
		expect(regionsFromCountries(countries)).toEqual(
			new Map([
				['Nordamerika', 700_000],
				['Europa', 200_000],
				['Pazifik', 100_000]
			])
		);
		expect(currenciesFromCountries(countries)).toEqual(
			new Map([
				['USD', 600_000],
				['CAD', 100_000],
				['EUR', 200_000],
				['JPY', 100_000]
			])
		);
	});

	it('gives no currency guess when much is unknown', () => {
		expect(
			currenciesFromCountries(
				normalize([
					['USA', 80],
					[OTHERS, 20]
				])
			)
		).toBeNull();
		// up to 10 % unknown is fine: the rest is scaled up
		expect(
			currenciesFromCountries(
				normalize([
					['USA', 90],
					[OTHERS, 10]
				])
			)
		).toEqual(new Map([['USD', 1_000_000]]));
	});
});

describe('lookThrough', () => {
	it('splits every holding by its weights and adds them up', () => {
		// World ETF 10 000,00 € (USA 70 %, Japan 30 %), US share 5 000,00 €, Bitcoin 2 500,00 €,
		// fund without data 2 500,00 €
		const buckets = lookThrough(
			[
				{
					id: 'etf',
					name: 'World',
					valueCents: 1_000_000,
					weights: {
						country: normalize([
							['USA', 70],
							['Japan', 30]
						])
					}
				},
				{
					id: 'share',
					name: 'Share',
					valueCents: 500_000,
					weights: { country: new Map([['USA', 1_000_000]]) }
				},
				{
					id: 'btc',
					name: 'Bitcoin',
					valueCents: 250_000,
					weights: { country: new Map([[NOT_APPLICABLE, 1_000_000]]) }
				},
				{ id: 'fund', name: 'Unknown', valueCents: 250_000, weights: {} }
			],
			'country'
		);
		// USA 7 000 + 5 000 = 12 000 € of 20 000 € = 60 %; Japan 3 000 € = 15 %
		expect(buckets).toEqual([
			{ key: 'USA', valueCents: 1_200_000, shareBp: 6_000 },
			{ key: 'Japan', valueCents: 300_000, shareBp: 1_500 },
			{ key: NOT_APPLICABLE, valueCents: 250_000, shareBp: 1_250 },
			{ key: NO_DATA, valueCents: 250_000, shareBp: 1_250 }
		]);
	});

	it('keeps the total exact with awkward splits', () => {
		const buckets = lookThrough(
			[
				{
					id: 'a',
					name: 'A',
					valueCents: 100,
					weights: {
						sector: normalize([
							['X', 1],
							['Y', 1],
							['Z', 1]
						])
					}
				}
			],
			'sector'
		);
		expect(buckets.reduce((sum, b) => sum + b.valueCents, 0)).toBe(100);
		expect(buckets.reduce((sum, b) => sum + b.shareBp, 0)).toBe(10_000);
		expect(buckets.map((b) => b.valueCents)).toEqual([34, 33, 33]);
	});

	it('puts "Sonstige" after the named buckets even when it is larger', () => {
		const buckets = lookThrough(
			[
				{
					id: 'a',
					name: 'A',
					valueCents: 1_000,
					weights: {
						region: normalize([
							[OTHERS, 60],
							['Europa', 40]
						])
					}
				}
			],
			'region'
		);
		expect(buckets.map((b) => b.key)).toEqual(['Europa', OTHERS]);
	});
});

describe('topHoldings', () => {
	it('adds the same company from several funds and direct shares', () => {
		// fund A 10 000 € with Alpha 5 % (500 €) and Beta 2 %; fund B 5 000 € with Alpha 10 % (500 €);
		// 1 000 € in Alpha shares directly → Alpha 2 000 € of 20 000 € = 10 %
		const top = topHoldings(
			[
				{
					valueCents: 1_000_000,
					holdings: [
						{ name: 'ALPHA SOFTWARE INC', isin: 'US00ALPHA004', ticker: null, weightPpm: 50_000 },
						{ name: 'BETA BANK AG', isin: null, ticker: null, weightPpm: 20_000 }
					]
				},
				{
					valueCents: 500_000,
					holdings: [
						{ name: 'Alpha Software', isin: 'US00ALPHA004', ticker: null, weightPpm: 100_000 }
					]
				},
				{
					valueCents: 100_000,
					holdings: [
						{
							name: 'Alpha Software Inc.',
							isin: 'US00ALPHA004',
							ticker: null,
							weightPpm: 1_000_000
						}
					]
				}
			],
			2_000_000
		);
		expect(top).toEqual([
			{
				name: 'ALPHA SOFTWARE INC',
				isin: 'US00ALPHA004',
				valueCents: 200_000,
				shareBp: 1_000,
				sources: 3
			},
			{ name: 'BETA BANK AG', isin: null, valueCents: 20_000, shareBp: 100, sources: 1 }
		]);
	});

	it('matches names without ISIN by their core', () => {
		const top = topHoldings(
			[
				{
					valueCents: 1_000,
					holdings: [{ name: 'Kappa Retail Corp', isin: null, ticker: null, weightPpm: 500_000 }]
				},
				{
					valueCents: 1_000,
					holdings: [{ name: 'KAPPA RETAIL CORP.', isin: null, ticker: null, weightPpm: 500_000 }]
				}
			],
			2_000
		);
		expect(top).toHaveLength(1);
		expect(top[0]).toMatchObject({ valueCents: 1_000, shareBp: 5_000, sources: 2 });
	});
});

describe('topHoldings with providers that name no ISIN', () => {
	const fund = (name: string, isin: string | null, weightPpm: number) => ({
		valueCents: 1_000_000,
		holdings: [{ name, isin, ticker: null, weightPpm }]
	});

	it('adds a company listed with ISIN by one fund and without by the other', () => {
		// 10 000 € each: 5 % + 6 % + 1 % = 1 200 €
		const parts = [
			fund('ALPHA SOFTWARE', null, 50_000),
			fund('Alpha Software Inc', 'US00ALPHA004', 60_000),
			fund('ALPHA SOFTWARE INC', null, 10_000)
		];
		const merged = {
			name: 'ALPHA SOFTWARE',
			isin: 'US00ALPHA004',
			valueCents: 120_000,
			shareBp: 400,
			sources: 3
		};
		expect(topHoldings(parts, 3_000_000)).toEqual([merged]);
		// the order of the funds does not matter
		expect(topHoldings([...parts].reverse(), 3_000_000)).toEqual([
			{ ...merged, name: 'ALPHA SOFTWARE INC' }
		]);
	});

	it('adds a share you named yourself through its ISIN', () => {
		const top = topHoldings(
			[
				fund('ALPHA SOFTWARE', null, 50_000),
				fund('Meine Alpha-Aktie', 'US00ALPHA004', 1_000_000),
				fund('ALPHA SOFTWARE INC', 'US00ALPHA004', 60_000)
			],
			3_000_000
		);
		expect(top).toHaveLength(1);
		expect(top[0]).toMatchObject({ valueCents: 1_110_000, sources: 3 });
	});

	it('does not mix up companies whose names consist of legal forms only', () => {
		expect(
			topHoldings([fund('SE', null, 50_000), fund('Co', null, 60_000)], 2_000_000)
		).toHaveLength(2);
	});

	it('keeps different companies apart', () => {
		expect(
			topHoldings(
				[fund('ALPHA SOFTWARE', null, 50_000), fund('ALPHA FOODS', 'US00FOODS001', 60_000)],
				2_000_000
			)
		).toHaveLength(2);
	});
});

describe('isStale', () => {
	it('flags data older than three months', () => {
		expect(isStale('2026-09-03', '2026-12-03')).toBe(false);
		expect(isStale('2026-09-02', '2026-12-03')).toBe(true);
		// 31 May minus three months is the end of February
		expect(isStale('2026-02-28', '2026-05-31')).toBe(false);
		expect(isStale('2026-02-27', '2026-05-31')).toBe(true);
	});
});

describe('bundled index data', () => {
	it('adds up to at most 100 % per index', () => {
		for (const index of INDICES) {
			for (const table of [index.countries, index.sectors, index.assetClasses]) {
				const sum = Object.values(table).reduce((total, w) => total + w, 0);
				expect(sum, `${index.key}`).toBeLessThanOrEqual(10_000);
				expect(sum, `${index.key}`).toBeGreaterThan(8_000);
			}
			// all countries are known (region and currency follow from them)
			for (const country of Object.keys(index.countries)) {
				expect(regionOf(country), `${index.key}: ${country}`).not.toBe('Sonstige');
			}
		}
	});

	it('recognises the index of a fund by ISIN, then by name', () => {
		expect(matchIndex({ isin: 'IE00B4L5Y983', name: 'Irgendein Name' })?.key).toBe('msci-world');
		expect(matchIndex({ isin: null, name: 'Beispiel MSCI World UCITS ETF' })?.key).toBe(
			'msci-world'
		);
		expect(matchIndex({ isin: null, name: 'Beispiel MSCI ACWI IMI ETF' })?.key).toBe(
			'msci-acwi-imi'
		);
		expect(matchIndex({ isin: null, name: 'Beispiel FTSE All-World ETF' })?.key).toBe(
			'ftse-all-world'
		);
		expect(matchIndex({ isin: null, name: 'Beispiel S&P 500 ETF' })?.key).toBe('sp500');
		expect(matchIndex({ isin: null, name: 'Beispiel MSCI Emerging Markets ETF' })?.key).toBe(
			'msci-em'
		);
		// a small-cap or ESG fund is not the plain index
		expect(matchIndex({ isin: null, name: 'Beispiel MSCI World Small Cap ETF' })).toBeUndefined();
		expect(matchIndex({ isin: null, name: 'Beispiel MSCI World ESG ETF' })).toBeUndefined();
		expect(matchIndex({ isin: null, name: 'Beispiel Gold ETC' })).toBeUndefined();
		expect(indexByKey('msci-world')?.name).toBe('MSCI World');
		expect(indexByKey('gibt-es-nicht')).toBeUndefined();
	});
});
