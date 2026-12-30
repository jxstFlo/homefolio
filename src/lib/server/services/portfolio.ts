import { and, asc, desc, eq, gte, isNotNull, isNull, lte, ne, sql } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import {
	accounts,
	categories,
	fxRates,
	prices,
	securities,
	trades,
	transactions,
	type SecurityKind,
	type TradeType
} from '#lib/db/schema.ts';
import { addDays, formatDate, toIsoDate } from '#lib/dates.ts';
import {
	applyTrade,
	averagePrice,
	cashEffect,
	completeTradeAmounts,
	editedTradeAmounts,
	EMPTY_POSITION,
	parseSplitRatio,
	PositionError,
	priceInEur,
	splitOrder,
	splitsFirst,
	TRADE_TYPE_LABELS,
	valuation,
	type Position,
	type PositionTrade
} from '#lib/domain/portfolio.ts';
import { priceAfterSplits, pricesAsTraded, type Split } from '#lib/domain/split-prices.ts';
import { taxClassesFor, type TaxClass } from '#lib/domain/tax-rules.ts';
import { uuidv7 } from '#lib/ids.ts';
import {
	cents,
	CRYPTO_DECIMALS,
	DEFAULT_DECIMALS,
	formatQuantity,
	priceColumns,
	priceFromColumns,
	ratioBp,
	roundQuantity,
	valueCents,
	type Cents,
	type Price,
	type Quantity
} from '#lib/money/index.ts';
import { markSnapshotsDirty } from './dirty.ts';
import { registerSnapshotSource, type SnapshotRow } from './snapshots.ts';
import { t } from '#lib/i18n/trades/index.ts';
import { storedName } from '#lib/domain/categories.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type Security = typeof securities.$inferSelect;
export type Trade = typeof trades.$inferSelect;

export class PortfolioError extends Error {
	readonly errors: Record<string, string>;
	constructor(errors: Record<string, string>) {
		super(Object.values(errors)[0] ?? t.invalid);
		this.errors = errors;
	}
}

// --- Securities ------------------------------------------------------------------

export interface SecurityInput {
	name: string;
	isin: string | null;
	symbol: string | null;
	kind: SecurityKind;
	currency: string;
	priceFetch: boolean;
	/** Decimals allowed for quantities (6 shares, 8 Bitcoin, up to 18); default by kind. */
	quantityDecimals?: number;
	/** How gains are taxed; null = suggested by the app. */
	taxClass?: TaxClass | null;
}

/** Usual decimals: shares 6, crypto 8 (Bitcoin) – Ether & Co. can be set to 18. */
export function defaultDecimals(kind: SecurityKind): number {
	return kind === 'crypto' ? CRYPTO_DECIMALS : DEFAULT_DECIMALS;
}

/**
 * Securities of the depot. Price sources of price-linked assets (`price_only`) are left out
 * unless `includePriceOnly` is set (price fetch, exchange rates).
 */
export function listSecurities(db: Db, options: { includePriceOnly?: boolean } = {}): Security[] {
	return db
		.select()
		.from(securities)
		.where(
			and(
				isNull(securities.deletedAt),
				options.includePriceOnly ? undefined : eq(securities.priceOnly, false)
			)
		)
		.orderBy(asc(securities.name))
		.all();
}

export function getSecurity(db: Db, id: string): Security | undefined {
	return db
		.select()
		.from(securities)
		.where(and(eq(securities.id, id), isNull(securities.deletedAt)))
		.get();
}

function assertUniqueIsin(db: Db, isin: string | null, ownId: string | null): void {
	if (!isin) return;
	const other = db
		.select({ id: securities.id })
		.from(securities)
		.where(eq(securities.isin, isin))
		.get();
	if (other && other.id !== ownId) throw new PortfolioError({ isin: t.isinExists });
}

/** A chosen tax class that no longer fits (the kind was changed) falls back to the suggestion. */
function matchingTaxClass(input: SecurityInput): TaxClass | null | undefined {
	const { taxClass } = input;
	return taxClass && !taxClassesFor(input.kind).includes(taxClass) ? null : taxClass;
}

export function createSecurity(db: Db, input: SecurityInput): string {
	assertUniqueIsin(db, input.isin, null);
	const id = uuidv7();
	db.insert(securities)
		.values({
			id,
			...input,
			taxClass: matchingTaxClass(input),
			quantityDecimals: input.quantityDecimals ?? defaultDecimals(input.kind)
		})
		.run();
	return id;
}

export function updateSecurity(db: Db, id: string, input: SecurityInput): void {
	assertUniqueIsin(db, input.isin, id);
	if (input.quantityDecimals !== undefined) {
		// fewer decimals only while no transaction uses more
		const tooPrecise = db
			.select({ quantity: trades.quantity })
			.from(trades)
			.where(eq(trades.securityId, id))
			.all()
			.some(
				(row) =>
					row.quantity !== null &&
					roundQuantity(row.quantity, input.quantityDecimals!) !== row.quantity
			);
		if (tooPrecise)
			throw new PortfolioError({
				quantityDecimals: t.moreDecimals
			});
	}
	db.update(securities)
		.set({ ...input, taxClass: matchingTaxClass(input) })
		.where(eq(securities.id, id))
		.run();
	markSnapshotsDirty();
}

/** A security can only be deleted when no transaction refers to it. */
export function deleteSecurity(db: Db, id: string): void {
	const used = db
		.select({ id: trades.id })
		.from(trades)
		.where(and(eq(trades.securityId, id), isNull(trades.deletedAt)))
		.limit(1)
		.get();
	if (used)
		throw new PortfolioError({
			_form: t.securityHasTrades
		});
	// The ISIN is released so the security can be created again later.
	db.update(securities)
		.set({ deletedAt: new Date().toISOString(), isin: null })
		.where(eq(securities.id, id))
		.run();
}

// --- Prices and exchange rates ---------------------------------------------------------

const priceColumnsOf = (close: Price) => {
	const { e4, e12 } = priceColumns(close);
	return { closeE4: e4, closeE12: e12 };
};
const closeOf = (row: Pick<typeof prices.$inferSelect, 'closeE4' | 'closeE12'>): Price =>
	priceFromColumns(row.closeE4, row.closeE12);
const tradePrice = (row: Pick<Trade, 'priceE4' | 'priceE12'>): Price | null =>
	row.priceE4 === null ? null : priceFromColumns(row.priceE4, row.priceE12);

/**
 * Stores a closing price. A manual price always wins: an automatic price never replaces
 * a manual one for the same day.
 */
export function setPrice(
	db: Db,
	securityId: string,
	date: string,
	close: Price,
	source: 'auto' | 'manual'
): void {
	const stored = priceColumnsOf(close);
	db.insert(prices)
		.values({ securityId, date, ...stored, source })
		.onConflictDoUpdate({
			target: [prices.securityId, prices.date],
			set: { ...stored, source },
			setWhere: source === 'auto' ? eq(prices.source, 'auto') : undefined
		})
		.run();
	markSnapshotsDirty();
}

export function deletePrice(db: Db, securityId: string, date: string): void {
	db.delete(prices)
		.where(and(eq(prices.securityId, securityId), eq(prices.date, date)))
		.run();
	markSnapshotsDirty();
}

export function listPrices(db: Db, securityId: string, limit?: number) {
	const query = db
		.select()
		.from(prices)
		.where(eq(prices.securityId, securityId))
		.orderBy(desc(prices.date));
	return (limit ? query.limit(limit).all() : query.all()).map((row) => ({
		date: row.date,
		close: closeOf(row),
		source: row.source
	}));
}

export function setFxRate(db: Db, date: string, currency: string, rateE6: number): void {
	db.insert(fxRates)
		.values({ date, currency, rateE6 })
		.onConflictDoUpdate({ target: [fxRates.date, fxRates.currency], set: { rateE6 } })
		.run();
	markSnapshotsDirty();
}

export interface EurPrice {
	price: Price;
	date: string;
}

/** Only transactions in depots and wallets that still exist. */
export const inExistingAccount = sql`${trades.accountId} in (select ${accounts.id} from ${accounts} where ${accounts.deletedAt} is null)`;

/** Splits of a security. Every depot has its own entry for the same split; it counts once. */
export function splitsOf(db: Db, securityId: string): Split[] {
	const rows = db
		.selectDistinct({ date: trades.date, ratio: trades.splitRatio })
		.from(trades)
		.where(
			and(
				eq(trades.securityId, securityId),
				eq(trades.type, 'split'),
				isNull(trades.deletedAt),
				inExistingAccount
			)
		)
		.orderBy(asc(trades.date))
		.all();
	return rows.flatMap(({ date, ratio }) => {
		const parsed = parseSplitRatio(ratio);
		return parsed ? [{ date, next: parsed[0], previous: parsed[1] }] : [];
	});
}

/** All prices of a security, oldest first, as they were really paid on their day. */
export function tradedPrices(
	db: Db,
	securityId: string,
	splits: readonly Split[] = splitsOf(db, securityId)
) {
	const list = db
		.select()
		.from(prices)
		.where(eq(prices.securityId, securityId))
		.orderBy(asc(prices.date))
		.all()
		.map((row) => ({ date: row.date, close: closeOf(row) }));
	return splits.length > 0 ? pricesAsTraded(list, splits) : list;
}

/** Latest known price in EUR on or before `until`; null when there is none (or no rate). */
export function latestEurPrice(
	db: Db,
	security: Pick<Security, 'id' | 'currency'>,
	until: string = toIsoDate()
): EurPrice | null {
	const splits = splitsOf(db, security.id);
	const price =
		splits.length > 0
			? tradedPrices(db, security.id, splits).findLast((entry) => entry.date <= until)
			: db
					.select()
					.from(prices)
					.where(and(eq(prices.securityId, security.id), lte(prices.date, until)))
					.orderBy(desc(prices.date))
					.limit(1)
					.all()
					.map((row) => ({ date: row.date, close: closeOf(row) }))[0];
	if (!price) return null;
	const close = priceAfterSplits(price, splits, until);
	if (security.currency === 'EUR') return { price: close, date: price.date };
	const rate = db
		.select()
		.from(fxRates)
		.where(and(eq(fxRates.currency, security.currency), lte(fxRates.date, until)))
		.orderBy(desc(fxRates.date))
		.limit(1)
		.get();
	return rate ? { price: priceInEur(close, rate.rateE6), date: price.date } : null;
}

// --- Transactions (trades) --------------------------------------------------------------

export interface TradeInput {
	accountId: string;
	securityId: string | null;
	date: string;
	type: TradeType;
	quantity: Quantity | null;
	/** Price per share in EUR. */
	price: Price | null;
	amountCents: Cents | null;
	feesCents: Cents;
	taxesCents: Cents;
	splitRatio: string | null;
	note: string | null;
	/** Account for the optional counter-booking (money for a purchase, proceeds, dividend). */
	cashAccountId: string | null;
	savingsPlanId?: string | null;
}

interface NormalizedTrade {
	accountId: string;
	securityId: string | null;
	date: string;
	type: TradeType;
	quantity: Quantity | null;
	price: Price | null;
	amountCents: Cents;
	feesCents: Cents;
	taxesCents: Cents;
	splitRatio: string | null;
	note: string | null;
	savingsPlanId: string | null;
}

const QUANTITY_TYPES: TradeType[] = ['buy', 'sell', 'transfer_in', 'transfer_out'];

/** Accounts that hold securities or coins. */
export const HOLDING_TYPES: string[] = ['brokerage', 'crypto_wallet'];

/** All transactions of a security in the order they were entered. */
function enteredTrades(db: Db | Tx, securityId: string, excludeId: string | null): Trade[] {
	return db
		.select()
		.from(trades)
		.where(
			and(
				eq(trades.securityId, securityId),
				isNull(trades.deletedAt),
				excludeId ? ne(trades.id, excludeId) : undefined
			)
		)
		.orderBy(asc(trades.date), asc(trades.createdAt), asc(trades.id))
		.all();
}

/** Transactions of a security in one depot, in the order they count. */
const tradesOf = (db: Db | Tx, accountId: string, securityId: string): Trade[] =>
	splitsFirst(enteredTrades(db, securityId, null)).filter((trade) => trade.accountId === accountId);

/** Throws when more would be sold than held in one of the depots. */
function assertPossible(entered: readonly (Trade | (NormalizedTrade & { createdAt: string }))[]) {
	const positions = new Map<string, Position>();
	for (const trade of splitsFirst(entered))
		positions.set(
			trade.accountId,
			applyTrade(positions.get(trade.accountId) ?? EMPTY_POSITION, trade)
		);
}

/** Columns of a transaction: the price is split into its two columns. */
function toRow({ price, ...trade }: NormalizedTrade) {
	const stored = price === null ? null : priceColumns(price);
	return { ...trade, priceE4: stored?.e4 ?? null, priceE12: stored?.e12 ?? null };
}

function normalize(db: Db, input: TradeInput, existing: Trade | null): NormalizedTrade {
	const errors: Record<string, string> = {};
	const account = db.select().from(accounts).where(eq(accounts.id, input.accountId)).get();
	if (!account || account.deletedAt || !HOLDING_TYPES.includes(account.type))
		errors.accountId = t.depotNeeded;
	const security = input.securityId ? getSecurity(db, input.securityId) : undefined;
	const needsSecurity = input.type !== 'fee' && input.type !== 'tax';
	if (needsSecurity && !security) errors.securityId = t.securityNeeded;
	if (input.cashAccountId) {
		const cash = db.select().from(accounts).where(eq(accounts.id, input.cashAccountId)).get();
		if (!cash || cash.deletedAt) errors.cashAccountId = t.cashAccountGone;
	}
	if (input.feesCents < 0) errors.fees = t.feesNegative;
	if (input.taxesCents < 0) errors.taxes = t.taxesNegative;

	let quantity: Quantity | null = null;
	let price: Price | null = null;
	let amount: Cents = cents(0);
	let splitRatio: string | null = null;
	const decimals = security?.quantityDecimals ?? DEFAULT_DECIMALS;
	const tooPrecise = (value: Quantity | null) =>
		value !== null && roundQuantity(value, decimals) !== value;

	if (QUANTITY_TYPES.includes(input.type)) {
		if (tooPrecise(input.quantity)) {
			errors.quantity = t.maxDecimals(decimals, security?.name ?? t.thisSecurity);
		} else if (input.type === 'transfer_out' && input.quantity && input.quantity > 0n) {
			quantity = input.quantity;
		} else {
			let complete: ReturnType<typeof completeTradeAmounts> = null;
			try {
				complete = completeTradeAmounts(input, decimals);
			} catch (error) {
				// e.g. 1 cent for a single wei: the price per unit would not fit into a number
				if (!(error instanceof RangeError)) throw error;
				errors.price = t.noMatch;
			}
			if (errors.price) {
				// already explained
			} else if (!complete) errors.quantity = t.twoOfThree;
			else if (complete.quantity <= 0n) errors.quantity = t.unitsNeeded;
			else if (complete.amountCents < 0) errors.amount = commonTexts.notNegative;
			else ({ quantity, price, amountCents: amount } = complete);
		}
	} else if (input.type === 'fee' && input.quantity !== null && input.quantity > 0n) {
		// a fee paid in units (network fee of a wallet): needs the coin, no euro amount
		if (!security) errors.securityId = t.feeCoinNeeded;
		else if (tooPrecise(input.quantity)) errors.quantity = t.maxDecimals(decimals, security.name);
		else {
			quantity = input.quantity;
		}
	} else if (input.type === 'split') {
		if (!parseSplitRatio(input.splitRatio)) errors.splitRatio = t.ratioNeeded;
		else splitRatio = input.splitRatio!.replace(/\s/g, '');
	} else if (input.amountCents === null || input.amountCents <= 0) {
		errors.amount = t.amountNeeded;
	} else {
		amount = input.amountCents;
	}
	if (Object.keys(errors).length > 0) throw new PortfolioError(errors);

	const normalized: NormalizedTrade = {
		accountId: input.accountId,
		securityId: security?.id ?? null,
		date: input.date,
		type: input.type,
		quantity,
		price,
		amountCents: amount,
		feesCents: input.type === 'split' ? cents(0) : input.feesCents,
		taxesCents: input.type === 'split' ? cents(0) : input.taxesCents,
		splitRatio,
		note: input.note?.trim() || null,
		savingsPlanId: input.savingsPlanId ?? null
	};

	// The whole history must stay possible: never more sold than held on any day.
	if (security) {
		const others = enteredTrades(db, security.id, existing?.id ?? null);
		const timeline = [
			...others,
			// a corrected transaction keeps its place among those of the same day
			{ ...normalized, createdAt: existing?.createdAt ?? '9999', id: existing?.id ?? '' }
		].sort((a, b) =>
			[a.date, a.createdAt, a.id].join('|') < [b.date, b.createdAt, b.id].join('|') ? -1 : 1
		);
		try {
			// an old history may keep its order, a new entry must not lead to that
			if (splitOrder(timeline) === 'impossible' && splitOrder(others) !== 'impossible')
				throw new PositionError();
			assertPossible(timeline);
		} catch (error) {
			if (error instanceof PositionError) {
				throw new PortfolioError({
					[input.type === 'split' ? 'splitRatio' : 'quantity']: t.notInDepot
				});
			}
			throw error;
		}
	}
	return normalized;
}

function writeCashBooking(
	tx: Tx,
	trade: NormalizedTrade,
	cashAccountId: string | null,
	now: string
): string | null {
	const effect = cashEffect(trade);
	if (!cashAccountId || effect === 0) return null;
	const security = trade.securityId
		? tx.select().from(securities).where(eq(securities.id, trade.securityId)).get()
		: undefined;
	// Dividends are income; buying and selling only moves money between account and depot.
	const dividendCategory =
		trade.type === 'dividend'
			? tx
					.select()
					.from(categories)
					.where(and(eq(categories.kind, 'income'), eq(categories.name, storedName('dividends'))))
					.get()
			: undefined;
	const id = uuidv7();
	tx.insert(transactions)
		.values({
			id,
			accountId: cashAccountId,
			date: trade.date,
			amountCents: effect,
			type: trade.type === 'dividend' ? 'income' : 'transfer',
			categoryId: dividendCategory?.id ?? null,
			payee: [TRADE_TYPE_LABELS[trade.type], security?.name].filter(Boolean).join(' '),
			note: trade.note,
			source: 'manual',
			createdAt: now,
			updatedAt: now
		})
		.run();
	return id;
}

/**
 * The price of a purchase or sale values the position until the closing price of that day is
 * loaded, which replaces it (source `auto`). The price of a savings plan purchase is itself only
 * the last known one and is not stored again.
 */
function rememberTradePrice(tx: Tx, trade: NormalizedTrade): void {
	if (trade.savingsPlanId) return;
	if (!trade.securityId || !trade.price || (trade.type !== 'buy' && trade.type !== 'sell')) return;
	const security = tx.select().from(securities).where(eq(securities.id, trade.securityId)).get();
	// The trade price is in EUR, so it is only a valid market price for EUR securities.
	if (security?.currency !== 'EUR') return;
	tx.insert(prices)
		.values({
			securityId: trade.securityId,
			date: trade.date,
			...priceColumnsOf(trade.price),
			source: 'auto'
		})
		.onConflictDoNothing()
		.run();
}

/**
 * Forgets the price that a corrected or deleted transaction left behind (a mistyped price would
 * otherwise value the position). It is recognised by day and amount; the price of another
 * transaction of that day takes its place.
 */
function forgetTradePrice(tx: Tx, trade: Trade): void {
	if (
		!trade.securityId ||
		trade.priceE4 === null ||
		(trade.type !== 'buy' && trade.type !== 'sell')
	)
		return;
	const security = tx.select().from(securities).where(eq(securities.id, trade.securityId)).get();
	if (security?.currency !== 'EUR') return; // its price was never stored
	const removed = tx
		.delete(prices)
		.where(
			and(
				eq(prices.securityId, trade.securityId),
				eq(prices.date, trade.date),
				eq(prices.closeE4, trade.priceE4),
				trade.priceE12 === null ? isNull(prices.closeE12) : eq(prices.closeE12, trade.priceE12)
			)
		)
		.run();
	if (removed.changes === 0) return;
	const others = tx
		.select()
		.from(trades)
		.where(
			and(
				eq(trades.securityId, trade.securityId),
				eq(trades.date, trade.date),
				ne(trades.id, trade.id),
				isNull(trades.deletedAt)
			)
		)
		.orderBy(asc(trades.createdAt), asc(trades.id))
		.all();
	for (const other of others) rememberTradePrice(tx, { ...other, price: tradePrice(other) });
}

/**
 * The cost that moved with a transfer was calculated when it was entered. After a change from
 * `from` on, the transfers of this security are followed in order and get the cost they carry
 * now, so that no cost is lost or counted twice.
 */
function refreshTransferCosts(tx: Tx, securityId: string | null, from: string): void {
	if (!securityId) return;
	const legs = tx
		.select()
		.from(trades)
		.where(
			and(
				eq(trades.securityId, securityId),
				eq(trades.type, 'transfer_out'),
				isNotNull(trades.transferId),
				isNull(trades.deletedAt),
				gte(trades.date, from)
			)
		)
		.orderBy(asc(trades.date), asc(trades.createdAt), asc(trades.id))
		.all();
	for (const leg of legs) {
		const timeline = tradesOf(tx, leg.accountId, securityId);
		const index = timeline.findIndex((trade) => trade.id === leg.id);
		const before = timeline.slice(0, index).reduce(applyTrade, EMPTY_POSITION);
		const cost = cents(before.costCents - applyTrade(before, leg).costCents);
		tx.update(trades)
			.set({ amountCents: cost })
			.where(
				and(
					eq(trades.transferId, leg.transferId!),
					eq(trades.type, 'transfer_in'),
					ne(trades.amountCents, cost)
				)
			)
			.run();
	}
}

export function createTrade(db: Db, input: TradeInput, now: Date = new Date()): string {
	const trade = normalize(db, input, null);
	const id = uuidv7(now.getTime());
	const timestamp = now.toISOString();
	db.transaction((tx) => {
		const cashTransactionId = writeCashBooking(tx, trade, input.cashAccountId, timestamp);
		tx.insert(trades)
			.values({
				id,
				...toRow(trade),
				cashTransactionId,
				createdAt: timestamp,
				updatedAt: timestamp
			})
			.run();
		rememberTradePrice(tx, trade);
		refreshTransferCosts(tx, trade.securityId, trade.date);
	});
	markSnapshotsDirty();
	return id;
}

function removeCashBooking(tx: Tx, trade: Trade): void {
	if (!trade.cashTransactionId) return;
	tx.update(trades).set({ cashTransactionId: null }).where(eq(trades.id, trade.id)).run();
	tx.delete(transactions).where(eq(transactions.id, trade.cashTransactionId)).run();
}

/** Refuses to take transactions out of a history that would then sell more than was held. */
function assertPossibleWithout(db: Db, legs: readonly Trade[]): void {
	const ids = new Set(legs.map((leg) => leg.id));
	for (const leg of legs) {
		if (!leg.securityId) continue;
		try {
			assertPossible(enteredTrades(db, leg.securityId, null).filter((trade) => !ids.has(trade.id)));
		} catch (error) {
			if (error instanceof PositionError) {
				throw new PortfolioError({
					_form: t.neededLater
				});
			}
			throw error;
		}
	}
}

export function updateTrade(db: Db, id: string, input: TradeInput, now: Date = new Date()): void {
	const existing = db.select().from(trades).where(eq(trades.id, id)).get();
	if (!existing || existing.deletedAt) throw new PortfolioError({ _form: t.missing });
	if (existing.transferId)
		throw new PortfolioError({
			_form: t.transferFixed
		});
	const sameKind = input.type === existing.type && QUANTITY_TYPES.includes(input.type);
	const trade = normalize(
		db,
		{
			...input,
			...(sameKind
				? editedTradeAmounts(
						{ ...existing, price: tradePrice(existing) },
						input,
						existing.savingsPlanId !== null
					)
				: {}),
			savingsPlanId: existing.savingsPlanId
		},
		existing
	);
	if (existing.accountId !== trade.accountId || existing.securityId !== trade.securityId)
		assertPossibleWithout(db, [existing]);
	const timestamp = now.toISOString();
	db.transaction((tx) => {
		removeCashBooking(tx, existing);
		const cashTransactionId = writeCashBooking(tx, trade, input.cashAccountId, timestamp);
		tx.update(trades)
			.set({ ...toRow(trade), cashTransactionId, updatedAt: timestamp })
			.where(eq(trades.id, id))
			.run();
		if (tradePrice(existing) !== trade.price || existing.date !== trade.date)
			forgetTradePrice(tx, existing);
		rememberTradePrice(tx, trade);
		const from = existing.date < trade.date ? existing.date : trade.date;
		for (const securityId of new Set([existing.securityId, trade.securityId]))
			refreshTransferCosts(tx, securityId, from);
	});
	markSnapshotsDirty();
}

/**
 * Deletes a transaction and its counter-booking, if the remaining history stays valid.
 * A transfer between two wallets/depots is deleted with both legs.
 */
export function deleteTrade(db: Db, id: string): void {
	const existing = db.select().from(trades).where(eq(trades.id, id)).get();
	if (!existing || existing.deletedAt) return;
	const legs = existing.transferId
		? db
				.select()
				.from(trades)
				.where(and(eq(trades.transferId, existing.transferId), isNull(trades.deletedAt)))
				.all()
		: [existing];
	assertPossibleWithout(db, legs);
	const deletedAt = new Date().toISOString();
	db.transaction((tx) => {
		for (const leg of legs) {
			removeCashBooking(tx, leg);
			tx.update(trades).set({ deletedAt }).where(eq(trades.id, leg.id)).run();
			forgetTradePrice(tx, leg);
		}
		refreshTransferCosts(tx, existing.securityId, existing.date);
	});
	markSnapshotsDirty();
}

export interface TransferInput {
	fromAccountId: string;
	toAccountId: string;
	securityId: string;
	date: string;
	quantity: Quantity | null;
	note: string | null;
}

/**
 * Moves units from one wallet/depot to another without gain or loss: "Ausgang" in the source
 * takes its share of the cost basis with it, "Eingang" in the target starts with that cost.
 */
/** Cost basis of the units that leave with a transfer (average cost, up to that day). */
function transferredCost(before: PositionTrade[], input: TransferInput): Cents {
	try {
		const position = before.reduce(applyTrade, EMPTY_POSITION);
		if (input.quantity! > position.quantity) {
			throw new PortfolioError({
				quantity: t.onlyThere(formatDate(input.date), formatQuantity(position.quantity))
			});
		}
		const after = applyTrade(position, {
			type: 'transfer_out',
			quantity: input.quantity,
			amountCents: cents(0),
			feesCents: cents(0),
			taxesCents: cents(0),
			splitRatio: null
		});
		return cents(position.costCents - after.costCents);
	} catch (error) {
		if (error instanceof PositionError) throw new PortfolioError({ quantity: error.message });
		throw error;
	}
}

export function transferHolding(db: Db, input: TransferInput, now: Date = new Date()): string {
	if (input.fromAccountId === input.toAccountId)
		throw new PortfolioError({ toAccountId: t.otherWallet });
	if (input.quantity === null || input.quantity <= 0n)
		throw new PortfolioError({ quantity: t.quantityNeeded });
	const before = tradesOf(db, input.fromAccountId, input.securityId).filter(
		(trade) => trade.date <= input.date
	);
	const costCents = transferredCost(before, input);
	const common = {
		securityId: input.securityId,
		date: input.date,
		quantity: input.quantity,
		price: null,
		feesCents: cents(0),
		taxesCents: cents(0),
		splitRatio: null,
		note: input.note,
		cashAccountId: null
	};
	const out = normalize(
		db,
		{ ...common, accountId: input.fromAccountId, type: 'transfer_out', amountCents: null },
		null
	);
	const into = normalize(
		db,
		{ ...common, accountId: input.toAccountId, type: 'transfer_in', amountCents: costCents },
		null
	);
	const transferId = uuidv7(now.getTime());
	const timestamp = now.toISOString();
	db.transaction((tx) => {
		for (const leg of [out, into]) {
			tx.insert(trades)
				.values({
					id: uuidv7(now.getTime()),
					...toRow(leg),
					transferId,
					createdAt: timestamp,
					updatedAt: timestamp
				})
				.run();
		}
		refreshTransferCosts(tx, input.securityId, input.date);
	});
	markSnapshotsDirty();
	return transferId;
}

export function getTrade(db: Db, id: string) {
	const trade = db
		.select()
		.from(trades)
		.where(and(eq(trades.id, id), isNull(trades.deletedAt)))
		.get();
	if (!trade) return undefined;
	const cash = trade.cashTransactionId
		? db
				.select({ accountId: transactions.accountId })
				.from(transactions)
				.where(eq(transactions.id, trade.cashTransactionId))
				.get()
		: undefined;
	return { ...trade, price: tradePrice(trade), cashAccountId: cash?.accountId ?? null };
}

export interface TradeRow {
	id: string;
	date: string;
	type: TradeType;
	accountName: string;
	securityId: string | null;
	securityName: string | null;
	quantity: Quantity | null;
	price: Price | null;
	amountCents: Cents;
	feesCents: Cents;
	taxesCents: Cents;
	splitRatio: string | null;
	fromSavingsPlan: boolean;
}

export function listTrades(
	db: Db,
	filters: { securityId?: string; limit?: number } = {}
): TradeRow[] {
	const rows = db
		.select({ trade: trades, accountName: accounts.name, securityName: securities.name })
		.from(trades)
		.innerJoin(accounts, eq(accounts.id, trades.accountId))
		.leftJoin(securities, eq(securities.id, trades.securityId))
		.where(
			and(
				isNull(trades.deletedAt),
				filters.securityId ? eq(trades.securityId, filters.securityId) : undefined
			)
		)
		.orderBy(desc(trades.date), desc(trades.createdAt))
		.limit(filters.limit ?? 1000)
		.all();
	return rows.map(({ trade, accountName, securityName }) => ({
		id: trade.id,
		date: trade.date,
		type: trade.type,
		accountName,
		securityId: trade.securityId,
		securityName,
		quantity: trade.quantity,
		price: tradePrice(trade),
		amountCents: trade.amountCents,
		feesCents: trade.feesCents,
		taxesCents: trade.taxesCents,
		splitRatio: trade.splitRatio,
		fromSavingsPlan: trade.savingsPlanId !== null
	}));
}

// --- Positions ------------------------------------------------------------------------

export interface PositionRow extends Position {
	accountId: string;
	securityId: string;
	securityName: string;
	kind: SecurityKind;
	averagePrice: Price | null;
	/** Current price in EUR; null when no price is known (the value then equals the cost). */
	price: Price | null;
	priceDate: string | null;
	valueCents: Cents;
	gainCents: Cents;
	gainBp: number | null;
}

/**
 * All positions (also closed ones, for their realized gains) at the end of `asOf`. Transactions
 * entered for a later day count from their day on.
 */
export function listPositions(db: Db, asOf: string = toIsoDate()): PositionRow[] {
	const entered = db
		.select()
		.from(trades)
		.where(
			and(
				isNull(trades.deletedAt),
				sql`${trades.securityId} is not null`,
				inExistingAccount,
				lte(trades.date, asOf)
			)
		)
		.orderBy(asc(trades.date), asc(trades.createdAt), asc(trades.id))
		.all();
	const all = splitsFirst(entered);
	const groups = new Map<string, Trade[]>();
	for (const trade of all) {
		const key = `${trade.accountId}|${trade.securityId}`;
		groups.set(key, [...(groups.get(key) ?? []), trade]);
	}
	const byId = new Map(
		db
			.select()
			.from(securities)
			.all()
			.map((s) => [s.id, s])
	);
	const result: PositionRow[] = [];
	for (const group of groups.values()) {
		const security = byId.get(group[0].securityId!);
		if (!security) continue;
		const position = group.reduce(applyTrade, EMPTY_POSITION);
		const price = position.quantity > 0n ? latestEurPrice(db, security, asOf) : null;
		const value = price
			? valuation(position, price.price)
			: { valueCents: position.costCents, gainCents: cents(0), gainBp: null };
		result.push({
			...position,
			accountId: group[0].accountId,
			securityId: security.id,
			securityName: security.name,
			kind: security.kind,
			averagePrice: averagePrice(position),
			price: price?.price ?? null,
			priceDate: price?.date ?? null,
			...value
		});
	}
	return result.sort(
		(a, b) => b.valueCents - a.valueCents || a.securityName.localeCompare(b.securityName, 'de')
	);
}

/** Value and cost basis of the open positions per depot. */
export function depotValues(
	db: Db,
	asOf: string = toIsoDate()
): Map<string, { valueCents: Cents; investedCents: Cents }> {
	const result = new Map<string, { valueCents: Cents; investedCents: Cents }>();
	for (const position of listPositions(db, asOf)) {
		const current = result.get(position.accountId) ?? {
			valueCents: cents(0),
			investedCents: cents(0)
		};
		result.set(position.accountId, {
			valueCents: cents(current.valueCents + position.valueCents),
			investedCents: cents(current.investedCents + position.costCents)
		});
	}
	return result;
}

export function depotTotals(db: Db) {
	let value = 0;
	let invested = 0;
	let open = 0;
	for (const position of listPositions(db)) {
		value += position.valueCents;
		invested += position.costCents;
		if (position.quantity > 0n) open++;
	}
	const gain = cents(value - invested);
	return {
		openPositions: open,
		valueCents: cents(value),
		investedCents: cents(invested),
		gainCents: gain,
		gainBp: ratioBp(gain, cents(invested))
	};
}

export interface PositionDay {
	date: string;
	valueCents: number;
	investedCents: number;
	inflowCents: number;
	outflowCents: number;
	/**
	 * Market value of the shares that were moved in or out that day ("Übertrag", "Einlieferung").
	 * Added up over the depots, moves between them cancel out; only what is left is a real flow.
	 */
	transferInCents: number;
	transferOutCents: number;
	/** The part of it (in minus out) that did not come from or go to another own depot. */
	outsideCents: number;
}

export interface PositionHistory {
	accountId: string;
	securityId: string;
	days: PositionDay[];
}

/**
 * Day-by-day history of every position from its first transaction up to `to`: market value
 * (last known price up to that day; without any price the cost), cost basis, and the money
 * that flowed in (purchases incl. fees) and out (sale proceeds, dividends; before tax).
 * Shares moved in or out are listed separately, valued at the market price: what they gained
 * before they arrived is no gain of this depot.
 */
export function positionHistories(db: Db, to: string): PositionHistory[] {
	const entered = db
		.select()
		.from(trades)
		.where(
			and(
				isNull(trades.deletedAt),
				sql`${trades.securityId} is not null`,
				inExistingAccount,
				lte(trades.date, to)
			)
		)
		.orderBy(asc(trades.date), asc(trades.createdAt), asc(trades.id))
		.all();
	const all = splitsFirst(entered);
	const groups = new Map<string, Trade[]>();
	for (const trade of all) {
		const key = `${trade.accountId}|${trade.securityId}`;
		groups.set(key, [...(groups.get(key) ?? []), trade]);
	}
	const byId = new Map(
		db
			.select()
			.from(securities)
			.all()
			.map((s) => [s.id, s])
	);
	const result: PositionHistory[] = [];

	for (const group of groups.values()) {
		const security = byId.get(group[0].securityId!);
		if (!security) continue;
		const splits = splitsOf(db, security.id);
		const priceList = tradedPrices(db, security.id, splits);
		const rates =
			security.currency === 'EUR'
				? []
				: db
						.select()
						.from(fxRates)
						.where(eq(fxRates.currency, security.currency))
						.orderBy(asc(fxRates.date))
						.all();
		const days: PositionDay[] = [];
		let position = EMPTY_POSITION;
		let tradeIndex = 0;
		let priceIndex = -1;
		let rateIndex = -1;
		for (let date = group[0].date; date <= to; date = addDays(date, 1)) {
			while (priceIndex + 1 < priceList.length && priceList[priceIndex + 1].date <= date)
				priceIndex++;
			while (rateIndex + 1 < rates.length && rates[rateIndex + 1].date <= date) rateIndex++;
			let price: Price | null =
				priceIndex >= 0 ? priceAfterSplits(priceList[priceIndex], splits, date) : null;
			if (price !== null && security.currency !== 'EUR') {
				price = rateIndex >= 0 ? priceInEur(price, rates[rateIndex].rateE6) : null;
			}
			let inflow = 0;
			let outflow = 0;
			let transferIn = 0;
			let transferOut = 0;
			let outside = 0;
			while (tradeIndex < group.length && group[tradeIndex].date === date) {
				const trade = group[tradeIndex++];
				const before = position;
				position = applyTrade(position, trade);
				if (trade.type === 'transfer_in' || trade.type === 'transfer_out') {
					// both sides have the same value: market price, or the cost while none is known
					const priced = price !== null && trade.quantity;
					const moved = priced
						? valueCents(trade.quantity!, price!)
						: Math.abs(position.costCents - before.costCents);
					if (trade.type === 'transfer_in') transferIn += moved;
					else transferOut += moved;
					if (!trade.transferId) {
						outside += trade.type === 'transfer_in' ? moved : -moved;
						// a fee for the move is a cost (without a price it is part of `moved`)
						if (priced) outflow -= trade.feesCents;
					}
					continue;
				}
				switch (trade.type) {
					case 'buy':
						inflow += trade.amountCents + trade.feesCents;
						break;
					case 'sell':
					case 'dividend':
						outflow += trade.amountCents - trade.feesCents;
						break;
					case 'fee':
						outflow -= trade.amountCents;
						break;
				}
			}
			const value =
				position.quantity === 0n
					? 0
					: price !== null
						? valueCents(position.quantity, price)
						: position.costCents;
			days.push({
				date,
				valueCents: value,
				investedCents: position.costCents,
				inflowCents: inflow,
				outflowCents: outflow,
				transferInCents: transferIn,
				transferOutCents: transferOut,
				outsideCents: outside
			});
		}
		result.push({ accountId: group[0].accountId, securityId: security.id, days });
	}
	return result;
}

/** Value of the positions of every depot for every day (for the net worth history). */
export function depotDailyValues(db: Db, to: string): SnapshotRow[] {
	const totals = new Map<string, { value: number; invested: number }>();
	for (const history of positionHistories(db, to)) {
		for (const day of history.days) {
			if (day.valueCents === 0 && day.investedCents === 0) continue;
			const key = `${day.date}|${history.accountId}`;
			const current = totals.get(key) ?? { value: 0, invested: 0 };
			totals.set(key, {
				value: current.value + day.valueCents,
				invested: current.invested + day.investedCents
			});
		}
	}
	return [...totals.entries()].map(([key, total]) => {
		const [date, accountId] = key.split('|');
		return {
			date,
			accountId,
			valueCents: cents(total.value),
			investedCents: cents(total.invested)
		};
	});
}

registerSnapshotSource(depotDailyValues);
