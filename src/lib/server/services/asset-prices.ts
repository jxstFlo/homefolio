// Assets linked to a price (table `asset_price_links`): the value of an asset
// follows a market price. The prices come from the normal price fetch (table `prices`); metal
// prices in USD are converted with the ECB rates (`fx_rates`).
import { and, asc, eq, isNull, lte, min, ne, sql } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import {
	accounts,
	assetPriceLinks,
	assetQuantityChanges,
	assetValuations,
	fxRates,
	prices,
	securities,
	transactions
} from '#lib/db/schema.ts';
import {
	convertQuantity,
	eurPriceOn,
	isMetal,
	linkedDailyValues,
	linkedValueCents,
	MAX_PAYMENT_DAYS,
	maxQuantity,
	METAL_CURRENCY,
	METAL_PRICE_UNIT,
	METALS,
	purchaseFlows,
	quantityOn,
	type AssetUnit,
	type DatedAmount,
	type PriceLink,
	type PriceSource
} from '#lib/domain/asset-price.ts';
import { t as amountTexts } from '#lib/i18n/amounts/index.ts';
import { t } from '#lib/i18n/assets/index.ts';
import { uuidv7 } from '#lib/ids.ts';
import { diffDays, formatDate } from '#lib/dates.ts';
import {
	cents,
	priceFromColumns,
	type Cents,
	type Price,
	type Quantity
} from '#lib/money/index.ts';
import { markSnapshotsDirty } from './dirty.ts';

export interface PriceLinkInput {
	source: PriceSource;
	/** Only for `ticker`. */
	ticker: string | null;
	/** Only for `ticker`: currency of the quotes (metals: always USD). */
	currency: string;
	quantity: Quantity;
	unit: AssetUnit;
	/** Only for `ticker` (metals: per troy ounce). */
	priceUnit: AssetUnit;
	finenessE4: number | null;
	premiumBp: number;
}

export type PriceLinkRow = typeof assetPriceLinks.$inferSelect;
export type QuantityChangeRow = typeof assetQuantityChanges.$inferSelect;

export interface PriceLinkInfo extends PriceLinkRow {
	symbol: string | null;
	currency: string;
	securityName: string;
	/** Later purchases and sales, the oldest first; `quantity` is the one at the start. */
	changes: QuantityChangeRow[];
}

export function getPriceLink(db: Db, accountId: string): PriceLinkInfo | null {
	return listPriceLinks(db).find((link) => link.accountId === accountId) ?? null;
}

export function listPriceLinks(db: Db): PriceLinkInfo[] {
	const changes = db
		.select()
		.from(assetQuantityChanges)
		.orderBy(asc(assetQuantityChanges.date), asc(assetQuantityChanges.createdAt))
		.all();
	return db
		.select({
			link: assetPriceLinks,
			symbol: securities.symbol,
			currency: securities.currency,
			securityName: securities.name
		})
		.from(assetPriceLinks)
		.innerJoin(securities, eq(securities.id, assetPriceLinks.securityId))
		.innerJoin(accounts, eq(accounts.id, assetPriceLinks.accountId))
		.where(isNull(accounts.deletedAt))
		.all()
		.map((row) => ({
			...row.link,
			symbol: row.symbol,
			currency: row.currency,
			securityName: row.securityName,
			changes: changes.filter((change) => change.linkId === row.link.id)
		}));
}

/**
 * The security whose prices are used. Metals: one shared "price only" security per metal.
 * Ticker: an existing security with the same ticker and currency (e.g. from the depot) is
 * reused, otherwise a "price only" one is created – it never shows up in the depot.
 */
export function ensurePriceSecurity(
	db: Db,
	source: PriceSource,
	ticker: string | null,
	currency: string
): string {
	const symbol = isMetal(source) ? METALS[source].symbol : (ticker ?? '').trim().toUpperCase();
	const wantedCurrency = isMetal(source) ? METAL_CURRENCY : currency.toUpperCase();
	const existing = db
		.select({ id: securities.id })
		.from(securities)
		.where(
			and(
				isNull(securities.deletedAt),
				sql`upper(${securities.symbol}) = ${symbol}`,
				eq(securities.currency, wantedCurrency)
			)
		)
		.get();
	if (existing) return existing.id;
	const id = uuidv7();
	db.insert(securities)
		.values({
			id,
			name: isMetal(source) ? t.metalPrice(METALS[source].label) : symbol,
			isin: null,
			symbol,
			kind: isMetal(source) ? 'commodity' : 'other',
			currency: wantedCurrency,
			priceFetch: true,
			priceOnly: true
		})
		.run();
	return id;
}

/** Links an asset to a price (or, with `null`, makes it a fixed value again). */
export function savePriceLink(
	db: Db,
	accountId: string,
	input: PriceLinkInput | null,
	now: Date = new Date()
): void {
	if (input === null) {
		db.delete(assetPriceLinks).where(eq(assetPriceLinks.accountId, accountId)).run();
		markSnapshotsDirty();
		return;
	}
	const securityId = ensurePriceSecurity(db, input.source, input.ticker, input.currency);
	const values = {
		source: input.source,
		securityId,
		quantity: input.quantity,
		unit: input.unit,
		priceUnit: isMetal(input.source) ? METAL_PRICE_UNIT : input.priceUnit,
		finenessE4: input.finenessE4,
		premiumBp: input.premiumBp,
		updatedAt: now.toISOString()
	};
	db.insert(assetPriceLinks)
		.values({ id: uuidv7(), accountId, createdAt: now.toISOString(), ...values })
		.onConflictDoUpdate({ target: assetPriceLinks.accountId, set: values })
		.run();
	markSnapshotsDirty();
}

/** Why this quantity is not possible: units that do not fit, too much, or less than nothing. */
function quantityProblem(
	base: { quantity: Quantity; unit: AssetUnit },
	changes: readonly Pick<QuantityChangeRow, 'date' | 'quantity' | 'unit'>[]
): string | null {
	if (changes.some((change) => convertQuantity(change.quantity, change.unit, base.unit) === null))
		return t.otherUnit;
	const day = changes.map((change) => change.date).sort();
	const most = maxQuantity(base.unit);
	if (base.quantity > most || day.some((date) => quantityOn(base, changes, date) > most))
		return t.quantityTooLarge;
	const short = day.find((date) => quantityOn(base, changes, date) < 0n);
	return short ? t.lessThanNothing(formatDate(short)) : null;
}

/** Checks a new quantity at the start against the purchases and sales after it. */
export function startQuantityProblem(
	db: Db,
	accountId: string | null,
	base: { quantity: Quantity; unit: AssetUnit }
): string | null {
	const link = accountId === null ? null : getPriceLink(db, accountId);
	return quantityProblem(base, link?.changes ?? []);
}

export interface QuantityChangeInput {
	date: string;
	/** Added (+) or taken away (−), in the unit of the asset. */
	quantity: Quantity;
	note: string | null;
}

/**
 * Enters (or with `id` corrects) that there is more or less of an asset from a day on. Days
 * before keep their value. Returns what is wrong, or null when it was saved.
 */
export function saveQuantityChange(
	db: Db,
	accountId: string,
	id: string | null,
	input: QuantityChangeInput,
	now: Date = new Date()
): string | null {
	const link = getPriceLink(db, accountId);
	const account = db.select().from(accounts).where(eq(accounts.id, accountId)).get();
	if (!link || !account) return t.notLinked;
	const before = link.changes.find((change) => change.id === id);
	if (id !== null && !before) return amountTexts.entryGone;
	if (input.date < account.openingDate) return t.beforeStart(formatDate(account.openingDate));
	// an entry keeps the unit it was made in
	const values = { ...input, unit: before?.unit ?? link.unit, updatedAt: now.toISOString() };
	const others = link.changes.filter((change) => change.id !== id);
	const problem = quantityProblem(link, [...others, values]);
	if (problem) return problem;
	if (before)
		db.update(assetQuantityChanges).set(values).where(eq(assetQuantityChanges.id, before.id)).run();
	else
		db.insert(assetQuantityChanges)
			.values({ id: uuidv7(), linkId: link.id, createdAt: now.toISOString(), ...values })
			.run();
	markSnapshotsDirty();
	return null;
}

/** Removes a purchase or sale; not possible when a later sale needs it. */
export function deleteQuantityChange(db: Db, accountId: string, id: string): string | null {
	const link = getPriceLink(db, accountId);
	if (!link?.changes.some((change) => change.id === id)) return null;
	const problem = quantityProblem(
		link,
		link.changes.filter((change) => change.id !== id)
	);
	if (problem) return problem;
	db.delete(assetQuantityChanges).where(eq(assetQuantityChanges.id, id)).run();
	markSnapshotsDirty();
	return null;
}

/**
 * Purchases and sales of price-linked assets together with the money that was moved for them
 * (`purchaseFlows`). `flows` belong to the change of the net worth, `unmatched` are payments
 * without a quantity.
 */
export function quantityFlows(
	db: Db,
	accountId: string,
	today: string
): { flows: DatedAmount[]; unmatched: DatedAmount[] } {
	const link = getPriceLink(db, accountId);
	const account = db.select().from(accounts).where(eq(accounts.id, accountId)).get();
	if (!link || !account) return { flows: [], unmatched: [] };
	const series = priceSeries(db, link.securityId);
	const rates = rateSeries(db, link.currency);
	// from this day on the value follows the quantity
	const priced = firstPricedDay(series, rates);
	const first = priced && priced > account.openingDate ? priced : account.openingDate;
	// without a price the asset still counts like any other: with the money booked to it
	const priceOn = (date: string) => eurPriceOn(series, rates, date);
	const changes = link.changes
		.filter((change) => change.date > first && change.date <= today)
		.map((change) => {
			const price = priceOn(change.date);
			const amount = convertQuantity(change.quantity, change.unit, link.unit);
			const value =
				price && amount !== null
					? linkedValueCents({ ...asLink(link, change.date), quantity: amount }, price)
					: null;
			return { date: change.date, amountCents: value ?? 0 };
		})
		.filter((change) => change.amountCents !== 0);
	const payments = db
		.select({ date: transactions.date, amountCents: transactions.amountCents })
		.from(transactions)
		.where(
			and(
				isNull(transactions.deletedAt),
				eq(transactions.type, 'transfer'),
				eq(transactions.accountId, accountId),
				// the first day: `enteredFlows` compares the payment with the first value
				ne(transactions.date, first),
				lte(transactions.date, today)
			)
		)
		.orderBy(asc(transactions.date))
		.all()
		.filter((payment) => payment.date < account.openingDate || priceOn(payment.date) !== null);
	const { flows, unmatched } = purchaseFlows(changes, payments);
	// bought before the first price: the value of the first priced day has it already
	const early = link.changes.filter(({ date }) => date > account.openingDate && date <= first);
	return {
		// until the first day the money is the value of the asset; `enteredFlows` takes care of that
		flows: flows.filter((flow) => flow.date >= first),
		unmatched: unmatched.filter(
			(payment) =>
				!early.some((change) => Math.abs(diffDays(change.date, payment.date)) <= MAX_PAYMENT_DAYS)
		)
	};
}

/** First day with a price in EUR: until then the asset keeps its fixed value like any other. */
function firstPricedDay(
	series: readonly { date: string }[],
	rates: readonly { date: string }[] | null
): string | null {
	if (series.length === 0 || rates?.length === 0) return null;
	return rates && rates[0].date > series[0].date ? rates[0].date : series[0].date;
}

/** `firstPricedDay` of every price-linked asset; null as long as there is no price. */
export function firstPricedDays(db: Db): Map<string, string | null> {
	return new Map(
		listPriceLinks(db).map((link) => [
			link.accountId,
			firstPricedDay(priceSeries(db, link.securityId), rateSeries(db, link.currency))
		])
	);
}

/** First day of the assets that follow the price of this security; null when there are none. */
export function linkedSince(db: Db, securityId: string): string | null {
	const row = db
		.select({ date: min(accounts.openingDate) })
		.from(assetPriceLinks)
		.innerJoin(accounts, eq(accounts.id, assetPriceLinks.accountId))
		.where(and(eq(assetPriceLinks.securityId, securityId), isNull(accounts.deletedAt)))
		.get();
	return row?.date ?? null;
}

/** Security ids whose prices the daily fetch has to load for linked assets. */
export function linkedSecurityIds(db: Db): Set<string> {
	return new Set(listPriceLinks(db).map((link) => link.securityId));
}

function priceSeries(db: Db, securityId: string) {
	return db
		.select()
		.from(prices)
		.where(eq(prices.securityId, securityId))
		.orderBy(asc(prices.date))
		.all()
		.map((row) => ({ date: row.date, close: priceFromColumns(row.closeE4, row.closeE12) }));
}

function rateSeries(db: Db, currency: string) {
	if (currency === 'EUR') return null;
	return db
		.select({ date: fxRates.date, rateE6: fxRates.rateE6 })
		.from(fxRates)
		.where(eq(fxRates.currency, currency))
		.orderBy(asc(fxRates.date))
		.all();
}

export interface LatestPrice {
	priceEur: Price;
	/** Day of the price itself. */
	date: string;
}

/** Latest price in EUR per price unit for a security (null without price or rate). */
export function latestLinkedPrice(
	db: Db,
	securityId: string,
	currency: string,
	asOf: string
): LatestPrice | null {
	const series = priceSeries(db, securityId).filter((price) => price.date <= asOf);
	const last = series.at(-1);
	if (!last) return null;
	const eur = eurPriceOn(series, rateSeries(db, currency), asOf);
	return eur === null ? null : { priceEur: eur, date: last.date };
}

/** The link with the quantity of a day. */
const asLink = (row: PriceLinkInfo, date: string): PriceLink => ({
	quantity: quantityOn(row, row.changes, date),
	unit: row.unit,
	priceUnit: row.priceUnit,
	finenessE4: row.finenessE4,
	premiumBp: row.premiumBp
});

export interface LinkedValue {
	valueCents: Cents;
	/** Where the value comes from today. */
	basis: 'price' | 'manual';
	price: LatestPrice | null;
}

/**
 * Current value of every price-linked asset. A manual valuation of today wins; otherwise the
 * latest price counts. Assets without any price yet are left out (they keep their fixed value).
 */
export function linkedValues(db: Db, today: string): Map<string, LinkedValue> {
	const result = new Map<string, LinkedValue>();
	for (const link of listPriceLinks(db)) {
		const price = latestLinkedPrice(db, link.securityId, link.currency, today);
		const manualToday = db
			.select({ valueCents: assetValuations.valueCents })
			.from(assetValuations)
			.where(and(eq(assetValuations.accountId, link.accountId), eq(assetValuations.date, today)))
			.get();
		if (manualToday) {
			result.set(link.accountId, { valueCents: manualToday.valueCents, basis: 'manual', price });
			continue;
		}
		const value = price ? linkedValueCents(asLink(link, today), price.priceEur) : null;
		if (value !== null) result.set(link.accountId, { valueCents: value, basis: 'price', price });
	}
	return result;
}

/**
 * Daily values of every price-linked asset for the net worth history (replace the fixed ones).
 * Before the first price there are none: the asset then keeps its fixed value like any other.
 */
export function linkedDailyRows(
	db: Db,
	to: string
): { date: string; accountId: string; valueCents: Cents }[] {
	const rows: { date: string; accountId: string; valueCents: Cents }[] = [];
	for (const link of listPriceLinks(db)) {
		const account = db.select().from(accounts).where(eq(accounts.id, link.accountId)).get();
		if (!account) continue;
		const valuations = db
			.select({ date: assetValuations.date, valueCents: assetValuations.valueCents })
			.from(assetValuations)
			.where(eq(assetValuations.accountId, link.accountId))
			.all();
		const series = priceSeries(db, link.securityId);
		const rates = rateSeries(db, link.currency);
		const priced = firstPricedDay(series, rates);
		if (priced === null) continue;
		const first = [account.openingDate, ...valuations.map((v) => v.date)].sort()[0];
		for (const day of linkedDailyValues({
			link,
			changes: link.changes,
			start: first,
			to,
			startValueCents: cents(account.openingBalanceCents),
			prices: series,
			rates,
			valuations
		})) {
			if (day.date < priced) continue;
			rows.push({ date: day.date, accountId: link.accountId, valueCents: day.valueCents });
		}
	}
	return rows;
}

/** Latest known prices for the live preview in the form, per source / ticker. */
export function previewPrices(
	db: Db,
	today: string
): {
	metals: Partial<Record<PriceSource, { priceEur: Price; date: string }>>;
	tickers: { symbol: string; currency: string; priceEur: Price; date: string }[];
} {
	const metals: Partial<Record<PriceSource, { priceEur: Price; date: string }>> = {};
	const tickers: { symbol: string; currency: string; priceEur: Price; date: string }[] = [];
	const all = db
		.select()
		.from(securities)
		.where(and(isNull(securities.deletedAt), sql`${securities.symbol} is not null`))
		.all();
	for (const security of all) {
		const latest = latestLinkedPrice(db, security.id, security.currency, today);
		if (!latest) continue;
		const metal = (Object.keys(METALS) as (keyof typeof METALS)[]).find(
			(key) => METALS[key].symbol === security.symbol && security.currency === METAL_CURRENCY
		);
		if (metal) metals[metal] = latest;
		tickers.push({
			symbol: security.symbol!.toUpperCase(),
			currency: security.currency,
			...latest
		});
	}
	return { metals, tickers };
}
