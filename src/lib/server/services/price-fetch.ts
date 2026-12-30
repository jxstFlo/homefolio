import { and, asc, eq, isNull, min } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { fxRates, prices, savingsPlans, securities, trades } from '#lib/db/schema.ts';
import { addDays, diffDays } from '#lib/dates.ts';
import {
	ECB_90_DAYS_URL,
	ECB_ALL_DAYS_URL,
	fetchEcbHistory,
	fetchEcbRates
} from '#lib/prices/ecb.ts';
import { yahooAdapter } from '#lib/prices/yahoo.ts';
import type { FetchFn, PriceAdapter } from '#lib/prices/types.ts';
import { linkedSecurityIds, linkedSince } from './asset-prices.ts';
import { listPositions, listSecurities, setFxRate, setPrice, type Security } from './portfolio.ts';
import { t as errorTexts } from '#lib/i18n/fetchErrors/index.ts';
import { t } from '#lib/i18n/prices/index.ts';

/** How far back prices are loaded for a security that has none yet. */
const INITIAL_DAYS = 365;
/** Longer without a price than this (weekends, holidays) means that prices are missing. */
const MAX_GAP_DAYS = 10;
/** First day of the ECB reference rates. */
const ECB_START = '1999-01-04';

/**
 * First day whose price is needed: the first purchase, for funds the start of that year (the
 * Vorabpauschale is calculated from the first price of the year), or the first day of an asset
 * that follows this price. Null when there is neither.
 */
function neededFrom(db: Db, security: Security): string | null {
	const first = db
		.select({ date: min(trades.date) })
		.from(trades)
		.where(and(eq(trades.securityId, security.id), isNull(trades.deletedAt)))
		.get()?.date;
	const fund = security.kind === 'etf' || security.kind === 'fund';
	const traded = first && fund ? `${first.slice(0, 4)}-01-01` : first;
	const since = linkedSince(db, security.id);
	// a few days more: the first day can be a weekend
	const linked = since && addDays(since, -5);
	return linked && (!traded || linked < traded) ? linked : (traded ?? null);
}

/**
 * Day from which the source was already asked per security without having older prices (metal
 * can be older than any price): not asked again until the next start of the app.
 */
const oldestAsked = new Map<string, string>();

/**
 * Day from which prices have to be loaded: the start of the first gap (purchases entered later
 * leave single prices with nothing in between), otherwise the last days. A few days of overlap
 * replace provisional values of the last trading days.
 */
function loadFrom(db: Db, security: Security, today: string): string {
	const needed = neededFrom(db, security);
	const known = db
		.select({ date: prices.date })
		.from(prices)
		.where(eq(prices.securityId, security.id))
		.orderBy(asc(prices.date))
		.all()
		.map((row) => row.date);
	const latest = known.at(-1);
	if (!latest) {
		const earliest = addDays(today, -INITIAL_DAYS);
		return needed && needed < earliest ? needed : earliest;
	}
	const asked = oldestAsked.get(security.id);
	let previous = needed && !(asked && asked <= needed) ? needed : known[0];
	for (const date of known) {
		if (date < previous) continue;
		if (diffDays(previous, date) > MAX_GAP_DAYS) return previous;
		previous = date;
	}
	return addDays(latest, -5);
}

/**
 * Loads missing daily closing prices for one security. Finds the ticker by ISIN when none
 * is stored. Returns the number of prices saved.
 */
export async function fetchPricesFor(
	db: Db,
	security: Security,
	adapter: PriceAdapter,
	today: string
): Promise<number> {
	let symbol = security.symbol;
	if (!symbol) {
		if (!security.isin) throw new Error(errorTexts.needsTicker(security.name));
		const [match] = await adapter.search(security.isin);
		if (!match) throw new Error(errorTexts.noTicker(security.name));
		symbol = match.symbol;
		db.update(securities).set({ symbol }).where(eq(securities.id, security.id)).run();
	}
	const from = loadFrom(db, security, today);
	const { currency, closes } = await adapter.getDailyCloses(symbol, from, today);
	if (currency && currency.toUpperCase() !== security.currency) {
		throw new Error(errorTexts.otherCurrency(security.name, currency, security.currency));
	}
	for (const close of closes) setPrice(db, security.id, close.date, close.close, 'auto');
	const asked = oldestAsked.get(security.id);
	if (closes.length > 0 && (!asked || from < asked)) oldestAsked.set(security.id, from);
	return closes.length;
}

/**
 * Daily job: prices for all securities that are held, bought by an active savings plan or price
 * a linked asset, and have the automatic fetch enabled.
 */
export async function fetchAllPrices(
	db: Db,
	adapter: PriceAdapter,
	today: string
): Promise<string> {
	const held = new Set(
		listPositions(db)
			.filter((p) => p.quantity > 0n)
			.map((p) => p.securityId)
	);
	// … those a savings plan is going to buy (it needs a price for the first purchase)
	for (const plan of db.select().from(savingsPlans).where(eq(savingsPlans.active, true)).all())
		held.add(plan.securityId);
	// … and the price sources of price-linked assets (gold, silver, any ticker)
	const linked = linkedSecurityIds(db);
	const wanted = listSecurities(db, { includePriceOnly: true }).filter(
		(security) => security.priceFetch && (held.has(security.id) || linked.has(security.id))
	);
	let saved = 0;
	const errors: string[] = [];
	for (const security of wanted) {
		try {
			saved += await fetchPricesFor(db, security, adapter, today);
		} catch (error) {
			errors.push(error instanceof Error ? error.message : String(error));
		}
	}
	if (errors.length > 0) throw new Error(errors.join(' · '));
	return t.pricesSaved(saved, wanted.length);
}

/**
 * First day an exchange rate is needed per foreign currency (first transaction or price of its
 * securities); null when there is neither.
 */
function ratesNeededFrom(db: Db): Map<string, string | null> {
	const result = new Map<string, string | null>();
	for (const security of listSecurities(db, { includePriceOnly: true })) {
		if (security.currency === 'EUR') continue;
		const priced = db
			.select({ date: min(prices.date) })
			.from(prices)
			.where(eq(prices.securityId, security.id))
			.get()?.date;
		const dates = [result.get(security.currency), neededFrom(db, security), priced];
		const first = dates.filter((date) => !!date).sort()[0] ?? null;
		result.set(security.currency, first && first < ECB_START ? ECB_START : first);
	}
	return result;
}

/** Daily job: ECB reference rates, only needed when a security is not in EUR. */
export async function fetchFxRates(db: Db, fetchFn: FetchFn = fetch): Promise<string> {
	const currencies = ratesNeededFrom(db);
	if (currencies.size === 0) return t.noForeignCurrencies;
	const firstRates = () =>
		new Map(
			db
				.select({ currency: fxRates.currency, first: min(fxRates.date) })
				.from(fxRates)
				.groupBy(fxRates.currency)
				.all()
				.map((row) => [row.currency, row.first])
		);
	const loadHistory = async (url: string, from: string): Promise<string> => {
		const days = (await fetchEcbHistory(fetchFn, url)).filter((day) => day.date >= from);
		let saved = 0;
		db.transaction(() => {
			for (const day of days) {
				for (const rate of day.rates) {
					if (!currencies.has(rate.currency)) continue;
					setFxRate(db, day.date, rate.currency, rate.rateE6);
					saved++;
				}
			}
		});
		return t.ratesSavedDays(saved, days.length);
	};

	let result: string | null = null;
	// A currency without any rate yet gets the last 90 days, so its price history can be valued.
	const known = firstRates();
	if ([...currencies.keys()].some((currency) => !known.has(currency)))
		result = await loadHistory(ECB_90_DAYS_URL, ECB_START);
	// Securities bought before that need older rates, back to a few days before the first one.
	const stored = firstRates();
	const oldest = [...currencies]
		.flatMap(([currency, from]) => {
			const first = stored.get(currency);
			return first && from && first > from ? [from] : [];
		})
		.sort()[0];
	if (oldest) result = await loadHistory(ECB_ALL_DAYS_URL, addDays(oldest, -MAX_GAP_DAYS));
	if (result) return result;

	const { date, rates } = await fetchEcbRates(fetchFn);
	const relevant = rates.filter((rate) => currencies.has(rate.currency));
	for (const rate of relevant) setFxRate(db, date, rate.currency, rate.rateE6);
	return t.ratesSaved(relevant.length, date);
}

/**
 * Right after an asset was linked to a new price source: load its prices (and the exchange
 * rates) at once instead of waiting for the night. Errors only end up in the log – the daily
 * job tries again.
 */
export async function refreshLinkedPrices(
	db: Db,
	today: string,
	adapter: PriceAdapter = yahooAdapter(),
	fetchFn: FetchFn = fetch
): Promise<void> {
	const linked = linkedSecurityIds(db);
	const wanted = listSecurities(db, { includePriceOnly: true }).filter(
		(security) => security.priceFetch && linked.has(security.id)
	);
	try {
		if (wanted.some((security) => security.currency !== 'EUR')) await fetchFxRates(db, fetchFn);
	} catch (error) {
		console.warn('Wechselkurse:', error instanceof Error ? error.message : error);
	}
	for (const security of wanted) {
		try {
			await fetchPricesFor(db, security, adapter, today);
		} catch (error) {
			console.warn('Kurse:', error instanceof Error ? error.message : error);
		}
	}
}
