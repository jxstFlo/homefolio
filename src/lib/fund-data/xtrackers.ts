/**
 * Xtrackers (DWS): the constituents of a fund can be exported as Excel file; the address
 * contains only the ISIN of the fund.
 *
 * Address and file layout were checked against the live site on 2026-12-24. If DWS changes
 * them, the download fails, the last data stays and the page shows the error.
 */
import { download } from './download.ts';
import { holdingsFromTable } from './table.ts';
import type { FundDataAdapter, ProviderFile } from './types.ts';
import { readXlsx } from './xlsx.ts';

export const xtrackersUrl = (isin: string) =>
	`https://etf.dws.com/etfdata/export/DEU/DEU/excel/product/constituent/${encodeURIComponent(isin)}/`;

export function parseXtrackersXlsx(data: Uint8Array, today: string | null = null): ProviderFile {
	return holdingsFromTable(readXlsx(data), today);
}

export const xtrackersAdapter: FundDataAdapter = {
	id: 'xtrackers',
	label: 'Xtrackers',
	supports: (fund) => /\bxtrackers\b|\bdb x-trackers\b/i.test(fund.name),
	async fetch(fund, fetchFn) {
		const data = await download('Xtrackers', xtrackersUrl(fund.isin), fetchFn);
		// the file names no date: the data counts as of today (in fact one or two days older)
		return parseXtrackersXlsx(data, new Date().toISOString().slice(0, 10));
	}
};
