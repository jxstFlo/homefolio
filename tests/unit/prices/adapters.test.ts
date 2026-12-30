import { describe, expect, it } from 'vitest';
import {
	fetchEcbHistory,
	fetchEcbRates,
	parseEcbHistory,
	parseEcbRates
} from '../../../src/lib/prices/ecb.ts';
import { priceE4 } from '../../../src/lib/money/index.ts';
import { parseDotDecimal } from '../../../src/lib/prices/types.ts';
import { yahooAdapter } from '../../../src/lib/prices/yahoo.ts';
import {
	ECB_HISTORY_XML,
	ECB_XML,
	jsonFetch,
	YAHOO_CHART,
	YAHOO_SEARCH
} from '../../fixtures/market.ts';

describe('parseDotDecimal', () => {
	it('turns external decimals into exact integers', () => {
		expect(parseDotDecimal('1.0812', 6)).toBe(1_081_200);
		expect(parseDotDecimal('162.35', 6)).toBe(162_350_000);
		expect(parseDotDecimal('123', 4)).toBe(1_230_000);
		// a dot is always the decimal separator here – "1.081" is not one thousand eighty-one
		expect(parseDotDecimal('1.081', 4)).toBe(10_810);
	});

	it('rounds extra digits half up', () => {
		expect(parseDotDecimal('103.123456', 4)).toBe(1_031_235);
		expect(parseDotDecimal('0.99995', 4)).toBe(10_000);
		expect(parseDotDecimal('0.00004', 4)).toBe(0);
	});

	it('rejects anything else', () => {
		expect(parseDotDecimal('1,5', 4)).toBeNull();
		expect(parseDotDecimal('-1.5', 4)).toBeNull();
		expect(parseDotDecimal('abc', 4)).toBeNull();
		expect(parseDotDecimal('', 4)).toBeNull();
	});
});

describe('ECB reference rates', () => {
	it('reads date and rates', () => {
		expect(parseEcbRates(ECB_XML)).toEqual({
			date: '2026-11-13',
			rates: [
				{ currency: 'USD', rateE6: 1_081_200 },
				{ currency: 'JPY', rateE6: 162_350_000 },
				{ currency: 'CHF', rateE6: 934_500 }
			]
		});
	});

	it('fails loudly on unexpected content', () => {
		expect(() => parseEcbRates('<html>Wartung</html>')).toThrow(/kein Datum/);
		expect(() => parseEcbHistory('<html>Wartung</html>')).toThrow(/keine Kurse/);
	});

	it('reads the 90-day history day by day', () => {
		const days = parseEcbHistory(ECB_HISTORY_XML);
		expect(days.map((day) => day.date)).toEqual(['2026-11-13', '2026-11-12', '2026-11-11']);
		expect(days[1].rates).toEqual([
			{ currency: 'USD', rateE6: 1_080_000 },
			{ currency: 'CHF', rateE6: 935_000 }
		]);
	});
});

describe('Yahoo adapter', () => {
	const adapter = yahooAdapter(
		jsonFetch({ '/v8/finance/chart/TEST.DE': YAHOO_CHART, '/v1/finance/search': YAHOO_SEARCH })
	);

	it('returns daily closes as integers, skipping days without a price', async () => {
		const result = await adapter.getDailyCloses('TEST.DE', '2026-11-01', '2026-11-14');
		expect(result.currency).toBe('EUR');
		expect(result.closes).toEqual([
			{ date: '2026-11-11', close: priceE4(1_015_000) },
			{ date: '2026-11-13', close: priceE4(1_031_235) }
		]);
	});

	it('only returns days inside the requested range', async () => {
		const result = await adapter.getDailyCloses('TEST.DE', '2026-11-12', '2026-11-12');
		expect(result.closes).toEqual([]);
	});

	it('searches by ISIN or name', async () => {
		expect(await adapter.search('IE00TEST0001')).toEqual([
			{ symbol: 'TEST.DE', name: 'Test World ETF', exchange: 'XETRA' },
			{ symbol: 'TEST.L', name: 'Test World', exchange: 'London' }
		]);
	});

	it('reports errors of the source', async () => {
		await expect(adapter.getDailyCloses('UNKNOWN', '2026-11-01', '2026-11-14')).rejects.toThrow(
			/HTTP 404/
		);
	});
});

describe('answers that are far too large', () => {
	const endless = (async () =>
		new Response(
			new ReadableStream({
				pull: (controller) => controller.enqueue(new Uint8Array(1024 * 1024).fill(32))
			})
		)) as typeof fetch;

	it('are not read to the end', async () => {
		await expect(fetchEcbRates(endless)).rejects.toThrow('Die Antwort ist zu groß');
		await expect(fetchEcbHistory(endless)).rejects.toThrow('Die Antwort ist zu groß');
		await expect(yahooAdapter(endless).search('x')).rejects.toThrow('Die Antwort ist zu groß');
		await expect(
			yahooAdapter(endless).getDailyCloses('X', '2026-01-01', '2026-01-02')
		).rejects.toThrow('Die Antwort ist zu groß');
	});
});
