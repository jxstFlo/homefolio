/**
 * ETF look-through: compositions of funds and the split of the whole portfolio.
 *
 * Sources, per dimension, in this order:
 * 1. your own entries (security_allocations) – always win,
 * 2. the provider's published holdings (fund_compositions; only with the setting on),
 * 3. the bundled index data (src/lib/data/indices.ts), recognised by ISIN/name or chosen by hand.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import {
	accounts,
	ALLOCATION_DIMENSIONS,
	fundCompositions,
	fundCompositionWeights,
	fundHoldings,
	securities,
	securityAllocations,
	type AllocationDimension
} from '#lib/db/schema.ts';
import {
	INDEX_DATA_AS_OF,
	indexByKey,
	INDICES,
	matchIndex,
	type IndexData
} from '#lib/data/indices.ts';
import {
	ASSET_CLASSES,
	canonicalAssetClass,
	canonicalCountry,
	canonicalCurrency,
	canonicalSector
} from '#lib/domain/geo.ts';
import {
	currenciesFromCountries,
	DIMENSION_LABELS,
	isStale,
	lookThrough,
	normalize,
	NOT_APPLICABLE,
	OTHERS,
	PPM,
	regionsFromCountries,
	splitInteger,
	topHoldings,
	type Bucket,
	type HoldingPart,
	type LookThroughItem,
	type TopHolding,
	type WeightSource
} from '#lib/domain/look-through.ts';
import { adapterFor, FUND_DATA_ADAPTERS, type FundDataAdapter } from '#lib/fund-data/index.ts';
import { compositionFromFile, type Composition } from '#lib/fund-data/types.ts';
import { uuidv7 } from '#lib/ids.ts';
import type { FetchFn } from '#lib/prices/types.ts';
import { listPriceLinks } from './asset-prices.ts';
import { accountValues } from './networth.ts';
import { getSecurity, listPositions, type Security } from './portfolio.ts';
import { t } from '#lib/i18n/prices/index.ts';

type Weights = Map<string, number>;

/** Funds get a composition; shares, coins and the like are described by their kind. */
export const FUND_KINDS = ['etf', 'fund'];

// --- Provider data ------------------------------------------------------------------

export interface StoredComposition {
	id: string;
	provider: string;
	asOf: string | null;
	fetchedAt: string | null;
	lastError: string | null;
	lastErrorAt: string | null;
	weights: Partial<Record<AllocationDimension, Weights>>;
	holdings: HoldingPart[];
}

export function getStoredComposition(db: Db, securityId: string): StoredComposition | null {
	const row = db
		.select()
		.from(fundCompositions)
		.where(eq(fundCompositions.securityId, securityId))
		.get();
	if (!row) return null;
	const weights: StoredComposition['weights'] = {};
	for (const w of db
		.select()
		.from(fundCompositionWeights)
		.where(eq(fundCompositionWeights.compositionId, row.id))
		.all()) {
		(weights[w.dimension] ??= new Map()).set(w.key, w.weightPpm);
	}
	const holdings = db
		.select()
		.from(fundHoldings)
		.where(eq(fundHoldings.compositionId, row.id))
		.all()
		.map((h) => ({ name: h.name, isin: h.isin, ticker: h.ticker, weightPpm: h.weightPpm }))
		.sort((a, b) => b.weightPpm - a.weightPpm);
	return { ...row, weights, holdings };
}

/** Replaces the provider data of a fund (weights and holdings together). */
export function saveComposition(
	db: Db,
	securityId: string,
	provider: string,
	composition: Composition,
	now: Date = new Date()
): void {
	db.transaction((tx) => {
		tx.delete(fundCompositions).where(eq(fundCompositions.securityId, securityId)).run();
		const id = uuidv7(now.getTime());
		tx.insert(fundCompositions)
			.values({ id, securityId, provider, asOf: composition.asOf, fetchedAt: now.toISOString() })
			.run();
		for (const [dimension, weights] of Object.entries(composition.weights)) {
			for (const [key, weightPpm] of weights) {
				tx.insert(fundCompositionWeights)
					.values({
						id: uuidv7(now.getTime()),
						compositionId: id,
						dimension: dimension as AllocationDimension,
						key,
						weightPpm
					})
					.run();
			}
		}
		for (const holding of composition.holdings) {
			tx.insert(fundHoldings)
				.values({ id: uuidv7(now.getTime()), compositionId: id, ...holding })
				.run();
		}
	});
}

/** A failed download only notes the error – the last data stays. */
function recordError(db: Db, securityId: string, provider: string, message: string, now: Date) {
	const existing = db
		.select({ id: fundCompositions.id })
		.from(fundCompositions)
		.where(eq(fundCompositions.securityId, securityId))
		.get();
	if (existing) {
		db.update(fundCompositions)
			.set({ lastError: message, lastErrorAt: now.toISOString() })
			.where(eq(fundCompositions.id, existing.id))
			.run();
	} else {
		db.insert(fundCompositions)
			.values({
				id: uuidv7(now.getTime()),
				securityId,
				provider,
				lastError: message,
				lastErrorAt: now.toISOString()
			})
			.run();
	}
}

/** ETFs and funds that are held right now (only these are downloaded). */
export function heldFunds(db: Db): Security[] {
	const held = new Set(
		listPositions(db)
			.filter((p) => p.quantity > 0n)
			.map((p) => p.securityId)
	);
	if (held.size === 0) return [];
	return db
		.select()
		.from(securities)
		.where(and(inArray(securities.id, [...held]), isNull(securities.deletedAt)))
		.all()
		.filter((s) => FUND_KINDS.includes(s.kind));
}

export interface RefreshResult {
	updated: string[];
	failed: { name: string; error: string }[];
	/** Held funds without ISIN or without a supported provider. */
	skipped: string[];
}

/**
 * Downloads the holdings of the held funds from their providers. Only the ISIN of a fund
 * leaves the server. A failure keeps the last data.
 */
export async function refreshFundData(
	db: Db,
	options: {
		adapters?: readonly FundDataAdapter[];
		fetchFn?: FetchFn;
		now?: Date;
		securityIds?: readonly string[];
	} = {}
): Promise<RefreshResult> {
	const { adapters = FUND_DATA_ADAPTERS, fetchFn = fetch, now = new Date() } = options;
	const result: RefreshResult = { updated: [], failed: [], skipped: [] };
	const run = new Map<string, Promise<unknown>>();
	const funds = heldFunds(db).filter(
		(fund) => !options.securityIds || options.securityIds.includes(fund.id)
	);
	for (const fund of funds) {
		const adapter = fund.isin
			? adapterFor({ isin: fund.isin, name: fund.name }, adapters)
			: undefined;
		if (!fund.isin || !adapter) {
			result.skipped.push(fund.name);
			continue;
		}
		try {
			const file = await adapter.fetch({ isin: fund.isin, name: fund.name }, fetchFn, run);
			saveComposition(db, fund.id, adapter.id, compositionFromFile(file), now);
			result.updated.push(fund.name);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			recordError(db, fund.id, adapter.id, message, now);
			result.failed.push({ name: fund.name, error: message });
		}
	}
	return result;
}

export function describeRefresh(result: RefreshResult): string {
	const parts = [`${result.updated.length} ETF aktualisiert`];
	if (result.failed.length > 0)
		parts.push(
			`${result.failed.length} fehlgeschlagen (${result.failed.map((f) => `${f.name}: ${f.error}`).join('; ')})`
		);
	if (result.skipped.length > 0) parts.push(t.noProvider(result.skipped.length));
	return parts.join(' · ');
}

/** Summary of a run; when not a single ETF could be loaded, the run counts as failed. */
export function summarizeRefresh(result: RefreshResult): string {
	const summary = describeRefresh(result);
	if (result.updated.length === 0 && result.failed.length > 0) throw new Error(summary);
	return summary;
}

// --- Composition of one security ---------------------------------------------------

export interface DimensionData {
	weights: Weights;
	source: WeightSource;
	/** Date of the data; null for your own entries and the kind of security. */
	asOf: string | null;
}

export interface SecurityComposition {
	dimensions: Partial<Record<AllocationDimension, DimensionData>>;
	index: IndexData | null;
	/** How the index was found: by hand, recognised from ISIN/name. */
	indexChosen: boolean;
	provider: StoredComposition | null;
	holdings: HoldingPart[];
}

/** Your own names are matched to the app's names where possible ("Vereinigte Staaten" → "USA"). */
const CANONICAL: Partial<Record<AllocationDimension, (text: string) => string>> = {
	country: canonicalCountry,
	sector: canonicalSector,
	asset_class: canonicalAssetClass,
	currency: canonicalCurrency
};

function manualWeights(db: Db, securityId: string): Partial<Record<AllocationDimension, Weights>> {
	const result: Partial<Record<AllocationDimension, Weights>> = {};
	const rows = db
		.select()
		.from(securityAllocations)
		.where(eq(securityAllocations.securityId, securityId))
		.all();
	for (const dimension of ALLOCATION_DIMENSIONS) {
		const canonical = CANONICAL[dimension] ?? ((text: string) => text);
		const own = rows.filter((row) => row.dimension === dimension);
		if (own.length > 0)
			result[dimension] = normalize(own.map((row) => [canonical(row.key), row.weightBp]));
	}
	return result;
}

/** Chooses the index of a fund by hand: a key, 'none' (no index) or null (recognise it). */
export function setIndexKey(db: Db, securityId: string, indexKey: string | null): void {
	if (indexKey !== null && indexKey !== 'none' && !indexByKey(indexKey))
		throw new Error(`Unknown index ${indexKey}`);
	db.update(securities).set({ indexKey }).where(eq(securities.id, securityId)).run();
}

/** Weights of the bundled index data, the rest to 100 % as "Sonstige". */
export function indexWeights(
	index: IndexData,
	fundName = ''
): Partial<Record<AllocationDimension, Weights>> {
	const table = (values: Record<string, number>) => {
		const sum = Object.values(values).reduce((total, v) => total + v, 0);
		return normalize([
			...Object.entries(values),
			...(sum < 10_000 ? [[OTHERS, 10_000 - sum] as const] : [])
		]);
	};
	const country = table(index.countries);
	const hedgedToEuro = /hedged/i.test(fundName) && /\beur\b|€/i.test(fundName);
	const currency = hedgedToEuro
		? new Map([['EUR', PPM]])
		: index.currencies
			? table(index.currencies)
			: currenciesFromCountries(country);
	return {
		country,
		region: regionsFromCountries(country),
		sector: table(index.sectors),
		asset_class: table(index.assetClasses),
		...(currency ? { currency } : {})
	};
}

/** The index of a fund: chosen by hand, otherwise recognised from ISIN and name. */
export function indexOf(security: Pick<Security, 'indexKey' | 'isin' | 'name' | 'kind'>) {
	if (security.indexKey === 'none') return { index: null, chosen: true };
	const chosen = indexByKey(security.indexKey);
	if (chosen) return { index: chosen, chosen: true };
	if (!FUND_KINDS.includes(security.kind)) return { index: null, chosen: false };
	return { index: matchIndex(security) ?? null, chosen: false };
}

/** Asset class of a security that is not a fund (or a fund without data). */
function kindAssetClass(kind: string): string | null {
	switch (kind) {
		case 'stock':
			return ASSET_CLASSES.equity;
		case 'bond':
			return ASSET_CLASSES.bonds;
		case 'crypto':
			return ASSET_CLASSES.crypto;
		case 'commodity':
			return ASSET_CLASSES.commodities;
		default:
			return null;
	}
}

export function securityComposition(db: Db, security: Security): SecurityComposition {
	const manual = manualWeights(db, security.id);
	const isFund = FUND_KINDS.includes(security.kind);
	const provider = isFund ? getStoredComposition(db, security.id) : null;
	const { index, chosen } = indexOf(security);
	const fromIndex = index ? indexWeights(index, security.name) : {};
	const dimensions: SecurityComposition['dimensions'] = {};
	for (const dimension of ALLOCATION_DIMENSIONS) {
		const own = manual[dimension];
		const fromProvider = provider?.asOf ? provider.weights[dimension] : undefined;
		if (own) dimensions[dimension] = { weights: own, source: 'manual', asOf: null };
		else if (fromProvider && fromProvider.size > 0)
			dimensions[dimension] = { weights: fromProvider, source: 'provider', asOf: provider!.asOf };
		else if (fromIndex[dimension])
			dimensions[dimension] = {
				weights: fromIndex[dimension]!,
				source: 'index',
				asOf: INDEX_DATA_AS_OF
			};
	}
	// your own countries also give the regions (unless you entered those, too)
	if (manual.country && !manual.region)
		dimensions.region = {
			weights: regionsFromCountries(manual.country),
			source: 'derived',
			asOf: null
		};
	// shares, bonds, coins: what they are follows from the kind
	if (!isFund) {
		const assetClass = kindAssetClass(security.kind);
		if (assetClass && !dimensions.asset_class)
			dimensions.asset_class = {
				weights: new Map([[assetClass, PPM]]),
				source: 'kind',
				asOf: null
			};
		if (security.kind !== 'crypto' && security.kind !== 'commodity' && !dimensions.currency)
			dimensions.currency = {
				weights: new Map([[security.currency, PPM]]),
				source: 'kind',
				asOf: null
			};
	}
	return {
		dimensions,
		index,
		indexChosen: chosen,
		provider,
		holdings: provider?.asOf ? provider.holdings : []
	};
}

/** What the security page shows: per dimension the split, its source and date. */
export function compositionView(db: Db, security: Security, today: string) {
	const composition = securityComposition(db, security);
	const provider = composition.provider;
	return {
		isFund: FUND_KINDS.includes(security.kind),
		indexKey: security.indexKey,
		index: composition.index ? { key: composition.index.key, name: composition.index.name } : null,
		indexChosen: composition.indexChosen,
		dimensions: ALLOCATION_DIMENSIONS.map((dimension) => {
			const data = composition.dimensions[dimension];
			const entries = data
				? splitInteger(10_000, [...data.weights])
						.map(([key, shareBp]) => ({ key, shareBp }))
						.sort(
							(a, b) => Number(a.key === OTHERS) - Number(b.key === OTHERS) || b.shareBp - a.shareBp
						)
				: [];
			return {
				dimension,
				label: DIMENSION_LABELS[dimension],
				source: data?.source ?? null,
				asOf: data?.asOf ?? null,
				stale: data?.asOf ? isStale(data.asOf, today) : false,
				entries
			};
		}),
		holdings: composition.holdings.slice(0, 10).map((h) => ({
			name: h.name,
			shareBp: Math.round(h.weightPpm / 100)
		})),
		provider: provider
			? {
					label:
						FUND_DATA_ADAPTERS.find((a) => a.id === provider.provider)?.label ?? provider.provider,
					asOf: provider.asOf,
					lastError: provider.lastError,
					lastErrorAt: provider.lastErrorAt
				}
			: null,
		providerSupported: Boolean(
			security.isin && adapterFor({ isin: security.isin, name: security.name }, FUND_DATA_ADAPTERS)
		)
	};
}

// --- Look-through of the whole portfolio -------------------------------------------

export interface FundStatus {
	securityId: string;
	name: string;
	/** Source of most dimensions (what the list shows). */
	source: WeightSource | null;
	asOf: string | null;
	stale: boolean;
	/** Dimensions without any data. */
	missing: AllocationDimension[];
	lastError: string | null;
}

export interface PortfolioLookThrough {
	totalCents: number;
	dimensions: Record<AllocationDimension, Bucket[]>;
	/** Per dimension: value of coins and real assets left out (they have no country etc.). */
	excludedCents: Record<AllocationDimension, number>;
	top: TopHolding[];
	/** Base of the "x % deines Depots" figures: all securities and coins. */
	depotCents: number;
	funds: FundStatus[];
}

/** Splits depots, coins and assets (that count towards the net worth) by all dimensions. */
/** The whole portfolio, or only what lies in one account (then also if it is not in the net worth). */
export function portfolioLookThrough(
	db: Db,
	today: string,
	accountId?: string
): PortfolioLookThrough {
	const counted = new Map(
		db
			.select({
				id: accounts.id,
				type: accounts.type,
				include: accounts.includeInNetWorth,
				deletedAt: accounts.deletedAt
			})
			.from(accounts)
			.all()
			.filter((a) => !a.deletedAt && (accountId ? a.id === accountId : a.include))
			.map((a) => [a.id, a.type])
	);
	const positions = listPositions(db).filter(
		(p) => p.quantity > 0n && p.valueCents > 0 && counted.has(p.accountId)
	);
	const items: LookThroughItem[] = [];
	const funds: FundStatus[] = [];
	const holdingSources: { valueCents: number; holdings: HoldingPart[] }[] = [];
	const bySecurity = new Map<string, number>();
	for (const p of positions)
		bySecurity.set(p.securityId, (bySecurity.get(p.securityId) ?? 0) + p.valueCents);

	for (const [securityId, valueCents] of bySecurity) {
		const security = getSecurity(db, securityId);
		if (!security) continue;
		const composition = securityComposition(db, security);
		const weights: LookThroughItem['weights'] = {};
		for (const [dimension, data] of Object.entries(composition.dimensions))
			weights[dimension as AllocationDimension] = data.weights;
		if (security.kind === 'crypto' || security.kind === 'commodity') {
			for (const dimension of ['region', 'country', 'sector', 'currency'] as const)
				weights[dimension] ??= new Map([[NOT_APPLICABLE, PPM]]);
		}
		items.push({ id: securityId, name: security.name, valueCents, weights });

		if (FUND_KINDS.includes(security.kind)) {
			const sources = Object.values(composition.dimensions).map((d) => d);
			const main =
				(['provider', 'manual', 'index'] as const).find((s) =>
					sources.some((d) => d.source === s)
				) ?? null;
			const asOf =
				sources
					.filter((d) => d.source === main)
					.map((d) => d.asOf)
					.find((d) => d !== null) ?? null;
			funds.push({
				securityId,
				name: security.name,
				source: main,
				asOf,
				stale: asOf !== null && isStale(asOf, today),
				missing: ALLOCATION_DIMENSIONS.filter((d) => !composition.dimensions[d]),
				lastError: composition.provider?.lastError ?? null
			});
			if (composition.holdings.length > 0)
				holdingSources.push({ valueCents, holdings: composition.holdings });
		} else if (security.kind === 'stock') {
			holdingSources.push({
				valueCents,
				holdings: [
					{ name: security.name, isin: security.isin, ticker: security.symbol, weightPpm: PPM }
				]
			});
		}
	}
	const depotCents = items.reduce((sum, item) => sum + item.valueCents, 0);

	// assets: gold & co. are precious metals, everything else a real asset
	const values = accountValues(db, today);
	const metals = new Set(
		listPriceLinks(db)
			.filter((link) => link.source !== 'ticker')
			.map((link) => link.accountId)
	);
	for (const [accountId, type] of counted) {
		if (type !== 'asset') continue;
		const valueCents = values.get(accountId) ?? 0;
		if (valueCents <= 0) continue;
		const assetClass = metals.has(accountId) ? ASSET_CLASSES.metals : ASSET_CLASSES.realAssets;
		items.push({
			id: accountId,
			name: assetClass,
			valueCents,
			weights: {
				region: new Map([[NOT_APPLICABLE, PPM]]),
				country: new Map([[NOT_APPLICABLE, PPM]]),
				sector: new Map([[NOT_APPLICABLE, PPM]]),
				currency: new Map([[NOT_APPLICABLE, PPM]]),
				asset_class: new Map([[assetClass, PPM]])
			}
		});
	}

	// Coins and real assets have no region, country, sector or currency: they are left out of
	// those splits (and named below them), so the percentages describe the securities.
	const outside = (item: LookThroughItem, dimension: AllocationDimension) => {
		const weights = item.weights[dimension];
		return weights?.size === 1 && weights.has(NOT_APPLICABLE);
	};
	const dimensions = Object.fromEntries(
		ALLOCATION_DIMENSIONS.map((dimension) => [
			dimension,
			lookThrough(
				items.filter((item) => !outside(item, dimension)),
				dimension
			)
		])
	) as Record<AllocationDimension, Bucket[]>;
	const excludedCents = Object.fromEntries(
		ALLOCATION_DIMENSIONS.map((dimension) => [
			dimension,
			items
				.filter((item) => outside(item, dimension))
				.reduce((sum, item) => sum + item.valueCents, 0)
		])
	) as Record<AllocationDimension, number>;
	return {
		totalCents: items.reduce((sum, item) => sum + item.valueCents, 0),
		dimensions,
		excludedCents,
		top: holdingSources.some((s) => s.holdings.length > 1)
			? topHoldings(holdingSources, depotCents)
			: [],
		depotCents,
		funds: funds.sort((a, b) => a.name.localeCompare(b.name))
	};
}

export { DIMENSION_LABELS, INDICES };
