/**
 * iShares (BlackRock): the full holdings of a fund as CSV, by the fund number of iShares. The
 * number is found in iShares' public product list – that list is loaded as a whole, so not even
 * the ISIN is sent for the lookup.
 *
 * Addresses and file layout were checked against the live site on 2026-12-24 (the ones known
 * before had been switched off). If iShares changes them again, the download fails, the last
 * data stays and the page shows the error.
 */
import type { FetchFn } from '#lib/prices/types.ts';
import { download } from './download.ts';
import { parseCsv } from './parse.ts';
import { holdingsFromTable } from './table.ts';
import type { FundDataAdapter, ProviderFile } from './types.ts';
import { t } from '#lib/i18n/fetchErrors/index.ts';

export const ISHARES_BASE = 'https://www.ishares.com';
/** Public product list of the German site (all funds with ISIN and product page). */
export const ISHARES_PRODUCT_LIST =
	`${ISHARES_BASE}/varnish-api/blk-product-screener-server/api/v1/product-screener/product-data` +
	'?country=de&language=de&siteName=de-ishares-v2&userType=individual';
/** Full holdings as CSV; the fund number follows. */
export const ISHARES_HOLDINGS =
	`${ISHARES_BASE}/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document` +
	'?appType=PRODUCT_PAGE&appSubType=ISHARES&targetSite=de-ishares-v2&locale=de_DE' +
	'&userType=individual&component=holdings&portfolioId=';

interface ProductEntry {
	pageUrl: string;
	ticker: string | null;
}

/**
 * Finds the product of an ISIN in the product list. The list is a large JSON object whose
 * exact layout iShares changes now and then – so any object that mentions the ISIN and a
 * product page ("/produkte/<nummer>/…") is accepted.
 */
export function findProduct(list: unknown, isin: string): ProductEntry | null {
	const strings = (value: unknown): string[] =>
		typeof value === 'string'
			? [value]
			: value && typeof value === 'object'
				? Object.values(value).flatMap(strings)
				: [];
	const visit = (node: unknown): ProductEntry | null => {
		if (!node || typeof node !== 'object') return null;
		const own = Object.values(node).flatMap((value) =>
			typeof value === 'object' &&
			value !== null &&
			!Array.isArray(value) &&
			Object.keys(value).length <= 3
				? strings(value)
				: typeof value === 'string'
					? [value]
					: []
		);
		if (own.includes(isin)) {
			const pageUrl = own.find(
				(text) => /\/produkte?\/\d+\//.test(text) || /\/products\/\d+\//.test(text)
			);
			if (pageUrl) {
				const record = node as Record<string, unknown>;
				const tickerValue = record.localExchangeTicker ?? record.ticker;
				const ticker = strings(tickerValue).find((t) => /^[A-Z0-9]{2,8}$/.test(t)) ?? null;
				return { pageUrl, ticker };
			}
		}
		for (const value of Object.values(node)) {
			const found = visit(value);
			if (found) return found;
		}
		return null;
	};
	return visit(list);
}

export function holdingsCsvUrl(product: ProductEntry): string {
	const id = /\/(?:produkte?|products)\/(\d+)/.exec(product.pageUrl)?.[1];
	if (!id) throw new Error(t.noFundNumber);
	return `${ISHARES_HOLDINGS}${id}`;
}

/** Parses the holdings CSV (German or English site). */
export function parseIsharesCsv(text: string): ProviderFile {
	return holdingsFromTable(parseCsv(text));
}

async function loadProductList(fetchFn: FetchFn): Promise<unknown> {
	const data = await download('iShares', ISHARES_PRODUCT_LIST, fetchFn);
	try {
		return JSON.parse(new TextDecoder().decode(data));
	} catch (error) {
		throw new Error(t.listUnreadable, { cause: error });
	}
}

export const isharesAdapter: FundDataAdapter = {
	id: 'ishares',
	label: 'iShares',
	supports: (fund) => /\bishares\b/i.test(fund.name),
	async fetch(fund, fetchFn, run = new Map()) {
		// about 4 MB for all funds together: once per run is enough
		const list = run.get(ISHARES_PRODUCT_LIST) ?? loadProductList(fetchFn);
		run.set(ISHARES_PRODUCT_LIST, list);
		const product = findProduct(await list, fund.isin);
		if (!product) throw new Error(t.notInList(fund.isin));
		const data = await download('iShares', holdingsCsvUrl(product), fetchFn);
		return parseIsharesCsv(new TextDecoder().decode(data));
	}
};
