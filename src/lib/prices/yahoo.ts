import { readText } from '../limited-response.ts';
import { priceFromFloat, type Price } from '../money/index.ts';
import { type FetchFn, type PriceAdapter } from './types.ts';
import { t } from '#lib/i18n/fetchErrors/index.ts';

const HEADERS = {
	'User-Agent': 'Mozilla/5.0 (compatible; price-fetcher)',
	Accept: 'application/json'
};

interface ChartResponse {
	chart?: {
		result?: {
			meta?: { currency?: string; gmtoffset?: number };
			timestamp?: number[];
			indicators?: { quote?: { close?: (number | null)[] }[] };
		}[];
		error?: { description?: string } | null;
	};
}

interface SearchResponse {
	quotes?: { symbol?: string; shortname?: string; longname?: string; exchDisp?: string }[];
}

/** Exchanges that quote in a hundredth of the currency (London: pence). */
const HUNDREDTHS: Record<string, string> = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' };

const unix = (isoDate: string) => Math.floor(Date.parse(`${isoDate}T00:00:00Z`) / 1000);

/** Adapter for the public chart data of Yahoo Finance (daily closing prices by ticker). */
export function yahooAdapter(fetchFn: FetchFn = fetch): PriceAdapter {
	return {
		async getDailyCloses(symbol, from, to) {
			const url =
				`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
				`?period1=${unix(from)}&period2=${unix(to) + 86_400}&interval=1d`;
			const response = await fetchFn(url, {
				headers: HEADERS,
				signal: AbortSignal.timeout(15_000)
			});
			if (!response.ok) throw new Error(t.priceFailed(symbol, response.status));
			const body = JSON.parse(await readText(response)) as ChartResponse;
			const result = body.chart?.result?.[0];
			if (!result) throw new Error(body.chart?.error?.description ?? t.noPrices(symbol));

			const offset = result.meta?.gmtoffset ?? 0;
			const closes = result.indicators?.quote?.[0]?.close ?? [];
			const quoted = result.meta?.currency ?? null;
			const main = quoted === null ? undefined : HUNDREDTHS[quoted];
			const byDate = new Map<string, Price>();
			(result.timestamp ?? []).forEach((timestamp, index) => {
				const close = closes[index];
				if (typeof close !== 'number' || !(close > 0)) return;
				// a price in pence is a hundredth of the price in pounds
				const price = priceFromFloat(main ? close / 100 : close);
				if (price === null || price <= 0n) return;
				// Trading day in the exchange's own time zone.
				const date = new Date((timestamp + offset) * 1000).toISOString().slice(0, 10);
				if (date >= from && date <= to) byDate.set(date, price);
			});
			return {
				currency: main ?? quoted,
				closes: [...byDate.entries()]
					.sort(([a], [b]) => (a < b ? -1 : 1))
					.map(([date, close]) => ({ date, close }))
			};
		},

		async search(query) {
			const url =
				`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}` +
				'&quotesCount=6&newsCount=0';
			const response = await fetchFn(url, {
				headers: HEADERS,
				signal: AbortSignal.timeout(15_000)
			});
			if (!response.ok) throw new Error(t.searchFailed(response.status));
			const body = JSON.parse(await readText(response)) as SearchResponse;
			return (body.quotes ?? [])
				.filter((quote) => typeof quote.symbol === 'string')
				.map((quote) => ({
					symbol: quote.symbol!,
					name: quote.longname ?? quote.shortname ?? quote.symbol!,
					exchange: quote.exchDisp ?? null
				}));
		}
	};
}
