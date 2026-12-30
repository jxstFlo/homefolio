import type { AllocationDimension } from '#lib/db/schema.ts';
import {
	ASSET_CLASSES,
	canonicalAssetClass,
	canonicalCountry,
	canonicalCurrency,
	canonicalSector,
	SECTORS
} from '#lib/domain/geo.ts';
import { normalize, PPM, regionsFromCountries } from '#lib/domain/look-through.ts';
import type { FetchFn } from '#lib/prices/types.ts';
import { t } from '#lib/i18n/fetchErrors/index.ts';

/** One line of a provider's holdings file. Weights in any unit, as integer (see parseNumberMicro). */
export interface ProviderRow {
	name: string;
	isin: string | null;
	ticker: string | null;
	weight: number;
	country: string | null;
	sector: string | null;
	assetClass: string | null;
	currency: string | null;
}

export interface ProviderFile {
	/** Date of the data (YYYY-MM-DD). */
	asOf: string;
	rows: ProviderRow[];
}

/**
 * Downloads the published holdings of a fund from its provider. Only the ISIN of the fund is
 * sent (or the provider's own fund number, looked up in its public product list). Exchangeable per provider.
 */
export interface FundDataAdapter {
	id: string;
	label: string;
	/** Whether this provider issues the fund (by ISIN prefix list or name). */
	supports(fund: { isin: string; name: string }): boolean;
	fetch(
		fund: { isin: string; name: string },
		fetchFn: FetchFn,
		/** Shared by all funds of one run, e.g. for a product list that is needed only once. */
		run?: Map<string, Promise<unknown>>
	): Promise<ProviderFile>;
}

export interface Composition {
	asOf: string;
	weights: Partial<Record<AllocationDimension, Map<string, number>>>;
	/** Largest holdings, in millionths of the fund (cash and derivatives left out). */
	holdings: { name: string; isin: string | null; ticker: string | null; weightPpm: number }[];
}

/** How many single holdings are kept per fund. */
export const MAX_HOLDINGS = 200;

/** Turns a holdings file into weights per dimension and the largest holdings. */
export function compositionFromFile(file: ProviderFile): Composition {
	const rows = file.rows.filter((row) => row.weight > 0);
	if (rows.length === 0) throw new Error(t.emptyFile);
	const total = rows.reduce((sum, row) => sum + row.weight, 0);
	const ppm = (row: ProviderRow) => Math.round((row.weight * PPM) / total);

	const assetClass = (row: ProviderRow) => {
		const value = row.assetClass ? canonicalAssetClass(row.assetClass) : null;
		if (value) return value;
		return row.sector && canonicalSector(row.sector) === SECTORS.cash
			? ASSET_CLASSES.cash
			: ASSET_CLASSES.equity;
	};
	const isCash = (row: ProviderRow) => assetClass(row) === ASSET_CLASSES.cash;
	// Where the provider leaves more than 10 % open, the dimension stays empty (the index data
	// or "Ohne Daten" then takes over) instead of blowing up the known part to 100 %.
	const by = (key: (row: ProviderRow) => string | null) => {
		const known = rows.filter((row) => key(row) !== null);
		const sum = (list: ProviderRow[]) => list.reduce((s, row) => s + row.weight, 0);
		const open = sum(rows.filter((row) => key(row) === null && !isCash(row)));
		if (open > total / 10) return new Map<string, number>();
		return normalize(known.map((row) => [key(row)!, row.weight] as const));
	};

	const country = by((row) =>
		isCash(row) ? null : row.country ? canonicalCountry(row.country) : null
	);
	const weights: Composition['weights'] = {
		country,
		region: regionsFromCountries(country),
		sector: by((row) =>
			isCash(row) ? SECTORS.cash : row.sector ? canonicalSector(row.sector) : null
		),
		currency: by((row) => (row.currency ? canonicalCurrency(row.currency) : null)),
		asset_class: by(assetClass)
	};
	for (const [dimension, map] of Object.entries(weights)) {
		if (map.size === 0) delete weights[dimension as AllocationDimension];
	}
	const holdings = rows
		.filter((row) => !isCash(row))
		.map((row) => ({ name: row.name, isin: row.isin, ticker: row.ticker, weightPpm: ppm(row) }))
		.filter((holding) => holding.weightPpm > 0)
		.sort((a, b) => b.weightPpm - a.weightPpm)
		.slice(0, MAX_HOLDINGS);
	return { asOf: file.asOf, weights, holdings };
}
