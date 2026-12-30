import { findColumns, findDate, parseNumberMicro } from './parse.ts';
import type { ProviderFile, ProviderRow } from './types.ts';
import { t } from '#lib/i18n/fetchErrors/index.ts';

/** Header names in German and English as used by the providers' holdings files. */
export const COLUMN_NAMES = {
	name: ['Name', 'Bezeichnung', 'Wertpapier', 'Security Name', 'Holding', 'Constituent Name'],
	isin: ['ISIN', 'ISIN Code'],
	ticker: ['Emittententicker', 'Ticker', 'Issuer Ticker', 'Symbol'],
	weight: [
		'Gewichtung (%)',
		'Gewichtung',
		'Gewicht',
		'Gewicht (%)',
		'Anteil (%)',
		'Weight (%)',
		'Weight',
		'Weighting',
		'% of Net Assets',
		'% of fund'
	],
	marketValue: ['Marktwert', 'Market Value'],
	country: ['Standort', 'Land', 'Country', 'Location', 'Country of Risk', 'Sitzland'],
	sector: ['Sektor', 'Branche', 'Sector', 'Industry Classification', 'Industry', 'GICS Sector'],
	assetClass: [
		'Anlageklasse',
		'Asset Class',
		'Typ des Wertpapiers',
		'Type of Security',
		'Asset Type'
	],
	currency: ['Marktwährung', 'Währung', 'Market Currency', 'Currency', 'Trading Currency']
} as const;

/** Every known file has these columns; without one the split would silently lose a part. */
const REQUIRED = ['country', 'sector', 'currency'] as const;

/** Whole currency units of an amount with two decimals ("8.358.670.993,04" → 8358670993). */
function wholeUnits(text: string): number | null {
	return /^-?[\d.,]+[.,]\d{2}$/.test(text) ? Number(text.slice(0, -3).replace(/[.,]/g, '')) : null;
}

/**
 * Recognises a list that stops halfway (3 % may be missing). With market values, the total is
 * extrapolated from the ten largest lines: percentages alone say little, because they are
 * rounded to 0,01 (a complete bond fund with 20 000 lines showed a sum of 76 %).
 */
function isComplete(
	lines: readonly { weight: number; marketValue: number | null }[],
	inPercent: boolean
): boolean {
	const whole = inPercent ? 100_000_000 : 1_000_000;
	const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);
	const top = [...lines].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).slice(0, 10);
	const topWeight = sum(top.map((line) => line.weight));
	const values = lines.map((line) => line.marketValue);
	if (values.every((value) => value !== null) && topWeight > 0) {
		const expected = (sum(top.map((line) => line.marketValue!)) / topWeight) * whole;
		// half a unit in the last digit of the rounded percentages (0,005 = 5000 millionths)
		const rounding = inPercent ? (5_000 * top.length) / topWeight : 0;
		return Math.abs(sum(values) / expected - 1) <= 0.03 + rounding;
	}
	return Math.abs(sum(lines.map((line) => line.weight)) / whole - 1) <= 0.03;
}

/** Excel stores dates as days since 1899-12-30. */
function excelSerialDate(text: string): string | null {
	if (!/^\d{5}(\.\d+)?$/.test(text)) return null;
	const days = Math.floor(Number(text));
	if (days < 30_000 || days > 80_000) return null;
	return new Date(Date.UTC(1899, 11, 30) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Finds the holdings table in a sheet (CSV or Excel): the first row with a name and a weight
 * column is the header; the date is taken from the lines above it. The table ends at the
 * first empty line. Files with a missing column or an incomplete list are rejected.
 */
export function holdingsFromTable(
	rows: string[][],
	fallbackDate: string | null = null
): ProviderFile {
	const headerIndex = rows.findIndex((row) => {
		const columns = findColumns(row, { name: COLUMN_NAMES.name, weight: COLUMN_NAMES.weight });
		return columns.name >= 0 && columns.weight >= 0;
	});
	if (headerIndex < 0) throw new Error(t.noTable);
	const columns = findColumns(rows[headerIndex], COLUMN_NAMES);
	let asOf: string | null = null;
	for (const row of rows.slice(0, headerIndex)) {
		for (const cell of row) {
			asOf ??= findDate(cell) ?? excelSerialDate(cell);
		}
	}
	asOf ??= fallbackDate;
	if (!asOf) throw new Error(t.noDate);

	for (const key of REQUIRED) {
		if (columns[key] < 0) throw new Error(t.noColumn(t.columns[key]));
	}

	const cell = (row: string[], index: number) => (index >= 0 ? (row[index] ?? '').trim() : '');
	const body = rows.slice(headerIndex + 1);
	const end = body.findIndex((row) => row.every((value) => value.trim() === ''));
	const lines = (end < 0 ? body : body.slice(0, end)).flatMap((row) => {
		const weight = parseNumberMicro(cell(row, columns.weight));
		return cell(row, columns.name) && weight !== null
			? [{ row, weight, marketValue: wholeUnits(cell(row, columns.marketValue)) }]
			: [];
	});
	if (lines.length === 0) throw new Error(t.emptyTable);
	if (!isComplete(lines, rows[headerIndex][columns.weight].includes('%')))
		throw new Error(t.incomplete);

	// iShares rounds the percentages to 0,01 – in funds with thousands of positions most become
	// 0,00. The market value is exact, so it is used when every line has one.
	const byMarketValue = lines.every((line) => line.marketValue !== null);
	const optional = (row: string[], index: number) => {
		const value = cell(row, index);
		return /^(-|unbekannt|unknown|n\/a)?$/i.test(value) ? null : value;
	};
	const result: ProviderRow[] = lines.map(({ row, weight, marketValue }) => {
		const isin = optional(row, columns.isin);
		return {
			name: cell(row, columns.name),
			isin: isin && /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin) ? isin : null,
			ticker: optional(row, columns.ticker),
			weight: byMarketValue ? marketValue! : weight,
			country: optional(row, columns.country),
			sector: optional(row, columns.sector),
			assetClass: optional(row, columns.assetClass),
			currency: optional(row, columns.currency)
		};
	});
	return { asOf, rows: result };
}
