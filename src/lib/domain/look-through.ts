/**
 * ETF look-through: splits the value of every holding (ETF, share, coin, asset) by region,
 * country, sector, currency and asset class, and adds everything up.
 *
 * Weights are integers in millionths (ppm, 100 % = 1 000 000); amounts in cents. A holding's
 * cents are split with the largest-remainder method, so the parts always add up exactly.
 */
import type { AllocationDimension } from '#lib/db/schema.ts';
import { currencyOf, NO_DATA, NOT_APPLICABLE, OTHERS, regionOf } from './geo.ts';
import { t } from '#lib/i18n/insights/index.ts';
import { t as accountsTexts } from '#lib/i18n/accounts/index.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';

export const PPM = 1_000_000;

export const DIMENSION_LABELS: Record<AllocationDimension, string> = {
	get region() {
		return t.regions;
	},
	get country() {
		return t.countries;
	},
	get sector() {
		return t.sectors;
	},
	get currency() {
		return t.currencies;
	},
	get asset_class() {
		return t.assetClasses;
	}
};

/** Short names for the segmented control (five segments fit on an iPhone). */
export const DIMENSION_SHORT_LABELS: Record<AllocationDimension, string> = {
	get region() {
		return t.region;
	},
	get country() {
		return t.country;
	},
	get sector() {
		return t.sector;
	},
	get currency() {
		return accountsTexts.currency;
	},
	get asset_class() {
		return t.class;
	}
};

export { NO_DATA, NOT_APPLICABLE, OTHERS };

export type Weights = ReadonlyMap<string, number>;

/** Where the weights of one dimension come from, in order of precedence. */
export type WeightSource = 'manual' | 'provider' | 'index' | 'derived' | 'kind';

export const SOURCE_LABELS: Record<WeightSource, string> = {
	get manual() {
		return commonTexts.byYou;
	},
	get provider() {
		return t.fromProvider;
	},
	get index() {
		return t.fromIndex;
	},
	get derived() {
		return t.fromCountries;
	},
	get kind() {
		return t.fromKind;
	}
};

/**
 * Turns raw integer weights (any scale, e.g. basis points or market values in cents) into
 * millionths that add up to exactly 1 000 000. Zero and negative entries (short positions, cash borrowing) are
 * dropped; equal keys are merged.
 */
export function normalize(entries: Iterable<readonly [string, number]>): Map<string, number> {
	const merged = new Map<string, number>();
	for (const [key, weight] of entries) {
		if (!(weight > 0)) continue;
		merged.set(key, (merged.get(key) ?? 0) + weight);
	}
	const total = [...merged.values()].reduce((sum, w) => sum + w, 0);
	if (total === 0) return new Map();
	return new Map(splitInteger(PPM, [...merged.entries()], total));
}

/**
 * Splits `amount` (an integer) in proportion to the weights; the parts add up exactly
 * (largest remainder, ties by order). Works for negative amounts too.
 */
export function splitInteger(
	amount: number,
	weights: readonly (readonly [string, number])[],
	total = weights.reduce((sum, [, w]) => sum + w, 0)
): [string, number][] {
	if (total <= 0 || weights.length === 0) return [];
	for (const [, w] of weights) {
		if (!Number.isSafeInteger(w)) throw new TypeError(`Weight must be an integer, got ${w}`);
	}
	const sign = amount < 0 ? -1 : 1;
	const abs = BigInt(Math.abs(amount));
	const bigTotal = BigInt(total);
	const parts = weights.map(([key, w], index) => {
		const exact = abs * BigInt(w);
		const floor = exact / bigTotal;
		return { key, floor, rest: exact - floor * bigTotal, index };
	});
	let missing = abs - parts.reduce((sum, p) => sum + p.floor, 0n);
	const byRest = [...parts].sort((a, b) =>
		a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1
	);
	for (const part of byRest) {
		if (missing <= 0n) break;
		part.floor += 1n;
		missing -= 1n;
	}
	return parts.map((p) => [p.key, sign * Number(p.floor)]);
}

/** Region and currency follow from the countries when a source has only countries. */
export function regionsFromCountries(countries: Weights): Map<string, number> {
	return normalize([...countries].map(([country, w]) => [regionOf(country), w]));
}

export function currenciesFromCountries(countries: Weights): Map<string, number> | null {
	const entries = [...countries].map(([country, w]) => [currencyOf(country), w] as const);
	// a large unknown part (e.g. "Sonstige") makes a guess pointless
	const unknown = entries.filter(([c]) => c === null).reduce((sum, [, w]) => sum + w, 0);
	if (unknown > PPM / 10) return null;
	return normalize(entries.filter((e): e is readonly [string, number] => e[0] !== null));
}

/** One holding as the look-through sees it. */
export interface LookThroughItem {
	id: string;
	name: string;
	valueCents: number;
	/** Weights per dimension; a missing dimension counts as `NO_DATA`. */
	weights: Partial<Record<AllocationDimension, Weights>>;
}

export interface Bucket {
	key: string;
	valueCents: number;
	/** Share of the total in basis points (0,01 %). */
	shareBp: number;
}

/** Adds up all holdings for one dimension, largest bucket first (fixed buckets last). */
export function lookThrough(items: readonly LookThroughItem[], dimension: AllocationDimension) {
	const sums = new Map<string, number>();
	for (const item of items) {
		if (item.valueCents === 0) continue;
		const weights = item.weights[dimension];
		const parts =
			weights && weights.size > 0
				? splitInteger(item.valueCents, [...weights])
				: [[NO_DATA, item.valueCents] as [string, number]];
		for (const [key, cents] of parts) sums.set(key, (sums.get(key) ?? 0) + cents);
	}
	const total = [...sums.values()].reduce((sum, v) => sum + v, 0);
	const last = [OTHERS, NOT_APPLICABLE, NO_DATA];
	const shares = new Map(
		splitInteger(
			10_000,
			[...sums.entries()].filter(([, v]) => v > 0)
		)
	);
	return [...sums.entries()]
		.filter(([, value]) => value !== 0)
		.map(([key, valueCents]) => ({
			key,
			valueCents,
			shareBp: total > 0 ? (shares.get(key) ?? 0) : 0
		}))
		.sort(
			(a, b) =>
				last.indexOf(a.key) - last.indexOf(b.key) ||
				b.valueCents - a.valueCents ||
				a.key.localeCompare(b.key)
		);
}

/** A single position inside a fund (or a share held directly). */
export interface HoldingPart {
	name: string;
	isin: string | null;
	ticker: string | null;
	weightPpm: number;
}

export interface TopHolding {
	name: string;
	isin: string | null;
	valueCents: number;
	/** Share of the base (all securities and coins) in basis points. */
	shareBp: number;
	/** Number of funds (and direct holdings) it comes from. */
	sources: number;
}

const nameKey = (part: HoldingPart) => {
	const full = part.name.toLowerCase();
	const core = full
		.replace(/\b(inc|corp|corporation|co|ltd|plc|ag|se|sa|nv|class [a-z])\b\.?/g, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
	return `name:${core || full}`;
};

/**
 * Finds the parts that are the same company: same ISIN or same core of the name. Both are
 * needed because iShares lists no ISINs and other providers do – a part with ISIN and name
 * connects the two.
 */
function companyOf(parts: readonly HoldingPart[]): (part: HoldingPart) => string {
	const parent = new Map<string, string>();
	const root = (key: string): string => {
		const next = parent.get(key);
		return next === undefined || next === key ? key : root(next);
	};
	for (const part of parts) {
		if (part.isin) parent.set(root(`isin:${part.isin}`), root(nameKey(part)));
	}
	return (part) => root(nameKey(part));
}

/**
 * The largest single positions across all funds and direct holdings, e.g. "Apple 4,8 % deines
 * Depots". `baseCents` is the value the share refers to.
 */
export function topHoldings(
	funds: readonly { valueCents: number; holdings: readonly HoldingPart[] }[],
	baseCents: number,
	limit = 10
): TopHolding[] {
	const byKey = new Map<
		string,
		{ name: string; isin: string | null; valueCents: number; sources: number }
	>();
	const company = companyOf(funds.flatMap((fund) => fund.holdings));
	for (const fund of funds) {
		for (const part of fund.holdings) {
			const cents = Math.round((fund.valueCents * part.weightPpm) / PPM);
			if (cents <= 0) continue;
			const key = company(part);
			const entry = byKey.get(key) ?? {
				name: part.name,
				isin: part.isin,
				valueCents: 0,
				sources: 0
			};
			entry.isin ??= part.isin;
			entry.valueCents += cents;
			entry.sources += 1;
			byKey.set(key, entry);
		}
	}
	return [...byKey.values()]
		.sort((a, b) => b.valueCents - a.valueCents || a.name.localeCompare(b.name))
		.slice(0, limit)
		.map((entry) => ({
			...entry,
			shareBp: baseCents > 0 ? Math.round((entry.valueCents * 10_000) / baseCents) : 0
		}));
}

/** Data older than three months gets a hint (e.g. as of 2026-08-31 on 2026-12-01). */
export function isStale(asOf: string, today: string): boolean {
	const [y, m, d] = today.split('-').map(Number);
	const limit = new Date(Date.UTC(y, m - 1 - 3, d));
	// 31 May minus three months is 28/29 February, not 3 March
	if (limit.getUTCDate() !== d) limit.setUTCDate(0);
	return asOf < limit.toISOString().slice(0, 10);
}
