import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FUND_DATA_ADAPTERS, adapterFor } from '../../../src/lib/fund-data/index.ts';
import {
	findProduct,
	holdingsCsvUrl,
	isharesAdapter,
	ISHARES_PRODUCT_LIST,
	parseIsharesCsv
} from '../../../src/lib/fund-data/ishares.ts';
import { findDate, parseCsv, parseNumberMicro } from '../../../src/lib/fund-data/parse.ts';
import { compositionFromFile } from '../../../src/lib/fund-data/types.ts';
import { readXlsx } from '../../../src/lib/fund-data/xlsx.ts';
import {
	parseXtrackersXlsx,
	xtrackersAdapter,
	xtrackersUrl
} from '../../../src/lib/fund-data/xtrackers.ts';
import type { FetchFn } from '../../../src/lib/prices/types.ts';
import {
	writePrefixedXlsx,
	writeZip,
	writeXlsx,
	xtrackersFixture,
	xtrackersLiveFixture
} from '../../fixtures/fund-data/xlsx.ts';

const fixture = (name: string) => fs.readFileSync(`tests/fixtures/fund-data/${name}`, 'utf8');

describe('parseNumberMicro', () => {
	it('reads German and English numbers exactly', () => {
		expect(parseNumberMicro('39,20')).toBe(39_200_000);
		expect(parseNumberMicro('1.234.567,89')).toBe(1_234_567_890_000);
		expect(parseNumberMicro('1,234,567.89')).toBe(1_234_567_890_000);
		expect(parseNumberMicro('55.00')).toBe(55_000_000);
		expect(parseNumberMicro('1,234')).toBe(1_234_000_000);
		expect(parseNumberMicro('4,8512 %')).toBe(4_851_200);
		expect(parseNumberMicro('-5.00')).toBe(-5_000_000);
		expect(parseNumberMicro('1E-1')).toBe(100_000);
		expect(parseNumberMicro('4.8512E-2')).toBe(48_512);
		// more than six decimals are rounded half up
		expect(parseNumberMicro('0.0000005')).toBe(1);
		expect(parseNumberMicro('0.0000004')).toBe(0);
		expect(parseNumberMicro('-')).toBeNull();
		expect(parseNumberMicro('')).toBeNull();
		expect(parseNumberMicro('abc')).toBeNull();
	});
});

describe('findDate', () => {
	it('understands the date formats of the providers', () => {
		expect(findDate('Fondsposition per 03.Dez.2026')).toBe('2026-12-03');
		expect(findDate('03.12.2026')).toBe('2026-12-03');
		expect(findDate('Nov 28, 2026')).toBe('2026-11-28');
		expect(findDate('3. März 2026')).toBe('2026-03-03');
		expect(findDate('2026-11-28')).toBe('2026-11-28');
		expect(findDate('keine Angabe')).toBeNull();
	});
});

describe('parseCsv', () => {
	it('handles quotes, separators and line breaks', () => {
		expect(parseCsv('a;"b;c";"d ""e"""\r\n1;2;3')).toEqual([
			['a', 'b;c', 'd "e"'],
			['1', '2', '3']
		]);
		expect(parseCsv('x,"1,5"\ny,2')).toEqual([
			['x', '1,5'],
			['y', '2']
		]);
	});
});

describe('iShares holdings CSV', () => {
	it('reads the German file', () => {
		const file = parseIsharesCsv(fixture('ishares-de.csv'));
		expect(file.asOf).toBe('2026-12-03');
		expect(file.rows).toHaveLength(6);
		expect(file.rows[0]).toEqual({
			name: 'ALPHA SOFTWARE INC',
			isin: 'US00ALPHA004',
			ticker: 'ALPH',
			// market value in whole euros, not the rounded percentage
			weight: 3_920_000,
			country: 'Vereinigte Staaten',
			sector: 'IT',
			assetClass: 'Aktien',
			currency: 'USD'
		});
	});

	it('turns the German file into weights (cash only counts as asset class and sector)', () => {
		const composition = compositionFromFile(parseIsharesCsv(fixture('ishares-de.csv')));
		// shares add up to 98 %: USA 39,2 / 98 = 40 %, Germany 20 %, UK 15 %, Japan 15 %, Canada 10 %
		expect(composition.weights.country).toEqual(
			new Map([
				['USA', 400_000],
				['Deutschland', 200_000],
				['Vereinigtes Königreich', 150_000],
				['Japan', 150_000],
				['Kanada', 100_000]
			])
		);
		expect(composition.weights.region).toEqual(
			new Map([
				['Nordamerika', 500_000],
				['Europa', 350_000],
				['Pazifik', 150_000]
			])
		);
		expect(composition.weights.sector).toEqual(
			new Map([
				['Informationstechnologie', 392_000],
				['Finanzen', 196_000],
				['Gesundheit', 147_000],
				['Zyklischer Konsum', 147_000],
				['Energie', 98_000],
				['Liquidität', 20_000]
			])
		);
		// cash in euro counts as euro
		expect(composition.weights.currency).toEqual(
			new Map([
				['USD', 392_000],
				['EUR', 216_000],
				['GBP', 147_000],
				['JPY', 147_000],
				['CAD', 98_000]
			])
		);
		expect(composition.weights.asset_class).toEqual(
			new Map([
				['Aktien', 980_000],
				['Liquidität', 20_000]
			])
		);
		expect(composition.holdings.map((h) => [h.name, h.weightPpm])).toEqual([
			['ALPHA SOFTWARE INC', 392_000],
			['BETA BANK AG', 196_000],
			['GAMMA PHARMA PLC', 147_000],
			['DELTA MOTORS KK', 147_000],
			['EPSILON ENERGY CORP', 98_000]
		]);
	});

	it('reads the English file and leaves out negative cash', () => {
		const file = parseIsharesCsv(fixture('ishares-en.csv'));
		expect(file.asOf).toBe('2026-11-28');
		const composition = compositionFromFile(file);
		expect(composition.weights.country).toEqual(
			new Map([
				['USA', 800_000],
				['Kanada', 200_000]
			])
		);
		expect(composition.weights.sector).toEqual(
			new Map([
				['Informationstechnologie', 500_000],
				['Zyklischer Konsum', 300_000],
				['Industrie', 200_000]
			])
		);
		expect(composition.weights.asset_class).toEqual(new Map([['Aktien', 1_000_000]]));
		expect(composition.holdings[0]).toEqual({
			name: 'ALPHA SOFTWARE INC',
			isin: null,
			ticker: 'ALPH',
			weightPpm: 500_000
		});
	});

	it('rejects files without a table or a date', () => {
		expect(() => parseIsharesCsv('<html>Wartungsarbeiten</html>')).toThrow(/keine Tabelle/);
		expect(() => parseIsharesCsv('Name,Weight (%)\nA,50')).toThrow(/kein Datum/);
	});

	it('weighs by market value, because the percentages are rounded to 0,01', () => {
		// layout of the live file (Dec 2026): 9 500 + 476 + 0,4 + 0,6 + 23 million = 10 000 million
		const composition = compositionFromFile(parseIsharesCsv(fixture('ishares-de-live.csv')));
		expect(composition.asOf).toBe('2026-12-22');
		expect(composition.weights.sector).toEqual(
			new Map([
				['Informationstechnologie', 950_000],
				['Rohstoffe & Materialien', 47_600],
				['Zyklischer Konsum', 100],
				['Liquidität', 2_300]
			])
		);
		// 9 977 million without cash: 95,2190 % · 4,7710 % · 0,0100 %
		expect(composition.weights.region).toEqual(
			new Map([
				['Nordamerika', 952_190],
				['Schwellenländer', 47_810]
			])
		);
		expect(composition.weights.country?.get('Vereinigte Arabische Emirate')).toBe(47_710);
	});

	it('rejects a file that stops halfway', () => {
		const lines = fixture('ishares-de.csv').split(/\r?\n/);
		expect(() => parseIsharesCsv(lines.slice(0, 7).join('\n'))).toThrow(/unvollständig/);
		// cut in the middle of a line
		const text = fixture('ishares-de.csv');
		expect(() => parseIsharesCsv(text.slice(0, text.indexOf('DELTA MOTORS') + 60))).toThrow(
			/unvollständig/
		);
	});

	it('accepts a complete list whose percentages are mostly rounded to 0,00', () => {
		// 4 000 bonds of 1 000 000,00 each: 0,025 % is shown as 0,02 or 0,03 – here cut to 0,02
		const rows = Array.from(
			{ length: 4_000 },
			(_, i) =>
				`"B${i}","BOND ${i}","Schatzbriefe","Anleihen","1.000.000,00","0,02","Italien","EUR"`
		);
		const file = parseIsharesCsv(
			[
				'Fondsposition per,"22.Dez.2026"',
				'',
				'Emittententicker,Name,Sektor,Anlageklasse,Marktwert,Gewichtung (%),Standort,Marktwährung',
				...rows,
				''
			].join('\n')
		);
		expect(file.rows).toHaveLength(4_000);
	});

	it('rejects a file without one of the columns for country, sector or currency', () => {
		const text = fixture('ishares-de.csv');
		expect(() => parseIsharesCsv(text.replace('Standort', 'Neuer Name'))).toThrow(/Spalte „Land“/);
		expect(() => parseIsharesCsv(text.replace('Sektor', 'Neuer Name'))).toThrow(/Spalte „Sektor“/);
		expect(() => parseIsharesCsv(text.replace('Marktwährung', 'Neuer Name'))).toThrow(
			/Spalte „Währung“/
		);
	});

	it('finds the product page in the product list', () => {
		const list = JSON.parse(fixture('ishares-products.json'));
		const product = findProduct(list, 'IE000EXAMPL2');
		expect(product).toEqual({
			pageUrl: '/de/privatanleger/de/produkte/222222/ishares-beispiel-usa-ucits-etf',
			ticker: 'BSPU'
		});
		expect(holdingsCsvUrl(product!)).toBe(
			'https://www.ishares.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appType=PRODUCT_PAGE&appSubType=ISHARES&targetSite=de-ishares-v2&locale=de_DE&userType=individual&component=holdings&portfolioId=222222'
		);
		expect(findProduct(list, 'IE000UNKNOWN')).toBeNull();
	});

	it('downloads the list and the file – no amounts leave the server', async () => {
		const requests: string[] = [];
		const fetchFn: FetchFn = async (url) => {
			requests.push(String(url));
			if (String(url) === ISHARES_PRODUCT_LIST)
				return new Response(fixture('ishares-products.json'));
			return new Response(fixture('ishares-en.csv'));
		};
		const file = await isharesAdapter.fetch(
			{ isin: 'IE000EXAMPL2', name: 'iShares Beispiel USA UCITS ETF' },
			fetchFn
		);
		expect(file.rows).toHaveLength(4);
		expect(requests).toHaveLength(2);
		expect(requests[1]).toMatch(/portfolioId=222222$/);
	});

	it('reports a failed download', async () => {
		const fetchFn: FetchFn = async () => new Response('nope', { status: 503 });
		await expect(
			isharesAdapter.fetch({ isin: 'IE000EXAMPL2', name: 'iShares X' }, fetchFn)
		).rejects.toThrow(/HTTP 503/);
	});
});

describe('Xtrackers constituents (Excel)', () => {
	it('reads an .xlsx file', () => {
		const rows = readXlsx(writeXlsx([['a', 1.5, null, 'd & e']]));
		expect(rows).toEqual([['a', '1.5', '', 'd & e']]);
	});

	it('turns the Excel list into weights', () => {
		const file = parseXtrackersXlsx(xtrackersFixture());
		expect(file.asOf).toBe('2026-11-28');
		const composition = compositionFromFile(file);
		expect(composition.weights.country).toEqual(
			new Map([
				['Deutschland', 500_000],
				['Frankreich', 300_000],
				['Niederlande', 100_000],
				['USA', 100_000]
			])
		);
		expect(composition.weights.region).toEqual(
			new Map([
				['Europa', 900_000],
				['Nordamerika', 100_000]
			])
		);
		expect(composition.weights.currency).toEqual(
			new Map([
				['EUR', 900_000],
				['USD', 100_000]
			])
		);
		expect(composition.weights.sector?.get('Informationstechnologie')).toBe(200_000);
		expect(composition.holdings[3]).toEqual({
			name: 'ALPHA SOFTWARE INC',
			isin: 'US00ALPHA004',
			ticker: null,
			weightPpm: 100_000
		});
	});

	it('reads an .xlsx file whose elements carry a namespace prefix (as DWS writes it)', () => {
		const rows = readXlsx(writePrefixedXlsx([['a', 1.5, null, 'd & e']]));
		expect(rows).toEqual([['a', '1.5', '', 'd & e']]);
	});

	it('knows the names of the live file', () => {
		const file = parseXtrackersXlsx(xtrackersLiveFixture(), '2026-12-24');
		expect(file.asOf).toBe('2026-12-24');
		const composition = compositionFromFile(file);
		// 95 % have a country: 60 / 95, 20 / 95, 15 / 95
		expect(composition.weights.country).toEqual(
			new Map([
				['USA', 631_579],
				['Vereinigtes Königreich', 210_526],
				['Südkorea', 157_895]
			])
		);
		expect(composition.weights.region?.has('Sonstige')).toBe(false);
		// 97 % have a sector (cash counts): 60 / 97, 20 / 97, 15 / 97, 2 / 97
		expect(composition.weights.sector).toEqual(
			new Map([
				['Informationstechnologie', 618_557],
				['Industrie', 206_186],
				['Rohstoffe & Materialien', 154_639],
				['Liquidität', 20_618]
			])
		);
		expect(composition.weights.asset_class).toEqual(
			new Map([
				['Aktien', 980_000],
				['Liquidität', 20_000]
			])
		);
	});

	it('leaves a dimension out when the provider does not know most of it', () => {
		// bond funds of DWS: sector "unbekannt" for nearly everything
		const composition = compositionFromFile(
			parseXtrackersXlsx(
				xtrackersLiveFixture([
					['ITALY (REPUBLIC OF)', 'IT0000000001', 'Italien', 'EUR', 'Bond', 'unbekannt', 0.88],
					['CROATIA (REPUBLIC OF)', 'HR0000000001', 'Kroatien', 'EUR', 'Bond', 'Government', 0.12]
				]),
				'2026-12-24'
			)
		);
		expect(composition.weights.sector).toBeUndefined();
		expect(composition.weights.region).toEqual(new Map([['Europa', 1_000_000]]));
		expect(composition.weights.asset_class).toEqual(new Map([['Anleihen', 1_000_000]]));
	});

	it('rejects a list whose weights do not add up to 100 %', () => {
		const half = xtrackersLiveFixture([
			['ALPHA SOFTWARE INC', 'US00ALPHA004', 'USA', 'USD', 'Aktien', 'Energie', 0.5]
		]);
		expect(() => parseXtrackersXlsx(half, '2026-12-24')).toThrow(/unvollständig/);
	});

	it('sends only the ISIN', async () => {
		const requests: string[] = [];
		const fetchFn: FetchFn = async (url) => {
			requests.push(String(url));
			return new Response(Buffer.from(xtrackersFixture()));
		};
		await xtrackersAdapter.fetch({ isin: 'LU000EXAMPL3', name: 'Xtrackers Beispiel' }, fetchFn);
		expect(requests).toEqual([xtrackersUrl('LU000EXAMPL3')]);
		expect(requests[0]).toBe(
			'https://etf.dws.com/etfdata/export/DEU/DEU/excel/product/constituent/LU000EXAMPL3/'
		);
	});

	it('rejects broken files', () => {
		expect(() => readXlsx(new TextEncoder().encode('kein zip'))).toThrow(/Excel/);
	});

	it('stops unpacking when a small file grows far too large', () => {
		// 40 MB of zeros each – packed only about 40 KB
		const zeros = Buffer.alloc(40 * 1024 * 1024);
		expect(() => readXlsx(writeZip([['xl/worksheets/sheet1.xml', zeros]]))).not.toThrow(/groß/);
		const bomb = writeZip([
			['a.xml', zeros],
			['b.xml', zeros],
			['xl/worksheets/sheet1.xml', zeros]
		]);
		expect(bomb.length).toBeLessThan(200_000);
		expect(() => readXlsx(bomb)).toThrow('Die Excel-Datei ist zu groß');
	});

	it('refuses a cell far outside of any list', () => {
		const sheet = '<worksheet><sheetData><row><c r="ZZZZZZ1"><v>1</v></c></row></sheetData>';
		expect(() => readXlsx(writeZip([['xl/worksheets/sheet1.xml', sheet]]))).toThrow(
			'Die Excel-Datei hat zu viele Spalten'
		);
	});
});

describe('adapterFor', () => {
	it('picks the provider by the fund name', () => {
		const pick = (name: string) =>
			adapterFor({ isin: 'IE000EXAMPL1', name }, FUND_DATA_ADAPTERS)?.id;
		expect(pick('iShares Core MSCI World UCITS ETF')).toBe('ishares');
		expect(pick('Xtrackers MSCI World UCITS ETF 1C')).toBe('xtrackers');
		expect(pick('Vanguard FTSE All-World UCITS ETF')).toBeUndefined();
	});
});

describe('messages when a download fails', () => {
	const fund = { isin: 'LU000EXAMPL3', name: 'Xtrackers Beispiel' };
	const message = (fetchFn: FetchFn) =>
		xtrackersAdapter.fetch(fund, fetchFn).then(
			() => 'ok',
			(error: Error) => error.message
		);
	const status = (code: number) => async () => new Response('', { status: code });

	it('are in plain German', async () => {
		expect(
			await message(async () => {
				throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
			})
		).toBe('Xtrackers hat nicht rechtzeitig geantwortet');
		expect(
			await message(async () => {
				throw new TypeError('fetch failed');
			})
		).toBe('Xtrackers ist gerade nicht erreichbar');
		expect(await message(status(403))).toBe('Xtrackers hat die Anfrage abgelehnt (HTTP 403)');
		expect(await message(status(429))).toBe('Xtrackers hat die Anfrage abgelehnt (HTTP 429)');
		expect(await message(status(404))).toBe('Xtrackers hat die Adresse geändert (HTTP 404)');
		expect(await message(status(503))).toBe('Xtrackers ist gerade gestört (HTTP 503)');
		expect(await message(async () => new Response('<html>Wartung</html>'))).toBe(
			'Xtrackers hat eine Webseite statt der Daten geschickt'
		);
	});

	it('cover a connection that breaks while the file is loading', async () => {
		const broken = new ReadableStream({
			start(controller) {
				controller.enqueue(new Uint8Array([80, 75]));
				controller.error(new TypeError('terminated'));
			}
		});
		expect(await message(async () => new Response(broken))).toBe(
			'Xtrackers ist gerade nicht erreichbar'
		);
	});

	it('cover an answer that does not end', async () => {
		let sent = 0;
		const endless = new ReadableStream({
			pull(controller) {
				sent += 1;
				controller.enqueue(new Uint8Array(1024 * 1024));
			}
		});
		expect(await message(async () => new Response(endless))).toBe(
			'Xtrackers hat eine viel zu große Datei geschickt'
		);
		expect(sent).toBeLessThan(40);
	});

	it('cover a product list that is no list', async () => {
		await expect(
			isharesAdapter.fetch(
				{ isin: 'IE000EXAMPL2', name: 'iShares X' },
				async () => new Response('Wartung')
			)
		).rejects.toThrow('iShares hat eine unlesbare Fondsliste geschickt');
	});
});
