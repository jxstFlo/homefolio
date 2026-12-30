import type { SecurityKind, TradeType } from '../db/schema.ts';
import {
	cents,
	divRound,
	priceStep,
	roundPrice,
	priceFromTotal,
	quantity as toQuantity,
	quantityFromTotal,
	ratioBp,
	valueCents,
	ZERO_QUANTITY,
	type Cents,
	type Price,
	type Quantity
} from '../money/index.ts';
import { QUANTITY_SCALE } from '../money/quantity.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t as tradesTexts } from '#lib/i18n/trades/index.ts';
import { t as geoTexts } from '#lib/i18n/geo/index.ts';

export const TRADE_TYPE_LABELS: Record<TradeType, string> = {
	get buy() {
		return commonTexts.purchase;
	},
	get sell() {
		return commonTexts.sale;
	},
	get dividend() {
		return tradesTexts.dividend;
	},
	get fee() {
		return tradesTexts.fee;
	},
	get tax() {
		return commonTexts.tax;
	},
	get split() {
		return tradesTexts.split;
	},
	get transfer_in() {
		return tradesTexts.deliveryIn;
	},
	get transfer_out() {
		return tradesTexts.deliveryOut;
	}
};

/** In a crypto wallet the same transactions have the usual crypto names. */
export const WALLET_TRADE_TYPE_LABELS: Partial<Record<TradeType, string>> = {
	get buy() {
		return commonTexts.purchase;
	},
	get sell() {
		return commonTexts.sale;
	},
	get transfer_in() {
		return tradesTexts.received;
	},
	get transfer_out() {
		return tradesTexts.sent;
	},
	get fee() {
		return tradesTexts.fee;
	}
};

export const SECURITY_KIND_LABELS: Record<SecurityKind, string> = {
	etf: 'ETF',
	get stock() {
		return tradesTexts.stock;
	},
	get fund() {
		return tradesTexts.fund;
	},
	get bond() {
		return tradesTexts.bond;
	},
	get crypto() {
		return tradesTexts.crypto;
	},
	get commodity() {
		return tradesTexts.commodity;
	},
	get other() {
		return geoTexts.names.Sonstiges;
	}
};

export interface PositionTrade {
	type: TradeType;
	quantity: Quantity | null;
	/** Total in EUR without fees and taxes. */
	amountCents: Cents;
	feesCents: Cents;
	taxesCents: Cents;
	splitRatio: string | null;
}

export interface Position {
	quantity: Quantity;
	/** Cost basis of the shares still held (purchase price incl. purchase fees). */
	costCents: Cents;
	/** Gains from sales: proceeds − sale fees − cost of the sold shares (before tax). */
	realizedCents: Cents;
	/** Gross dividends received. */
	dividendsCents: Cents;
	feesCents: Cents;
	taxesCents: Cents;
}

export const EMPTY_POSITION: Position = {
	quantity: ZERO_QUANTITY,
	costCents: cents(0),
	realizedCents: cents(0),
	dividendsCents: cents(0),
	feesCents: cents(0),
	taxesCents: cents(0)
};

export class PositionError extends Error {}

/** "4:1" → [4, 1]: four new shares for one old share. */
export function parseSplitRatio(text: string | null): [number, number] | null {
	const match = /^\s*(\d{1,6})\s*:\s*(\d{1,6})\s*$/.exec(text ?? '');
	if (!match) return null;
	const [next, previous] = [Number(match[1]), Number(match[2])];
	return next > 0 && previous > 0 ? [next, previous] : null;
}

/**
 * Applies one transaction to a position (average cost method):
 * - buying adds shares and cost (price + fees),
 * - selling removes the proportional share of the cost and realizes the difference,
 * - a split changes the number of shares but not the cost.
 */
export function applyTrade(position: Position, trade: PositionTrade): Position {
	const quantity = trade.quantity ?? ZERO_QUANTITY;
	const next = { ...position };
	const fees = (extra: number = 0) => cents(position.feesCents + trade.feesCents + extra);
	const taxes = (extra: number = 0) => cents(position.taxesCents + trade.taxesCents + extra);
	/** Cost of `part` of the held units (proportional, average cost method). */
	const costOf = (part: Quantity): Cents =>
		part === position.quantity
			? position.costCents
			: cents(Number(divRound(BigInt(position.costCents) * part, position.quantity)));
	const remove = (part: Quantity) => {
		if (part > position.quantity) {
			throw new PositionError(tradesTexts.notEnough);
		}
		next.quantity = toQuantity(position.quantity - part);
		const cost = costOf(part);
		next.costCents = cents(position.costCents - cost);
		return cost;
	};

	switch (trade.type) {
		case 'buy':
		case 'transfer_in':
			next.quantity = toQuantity(position.quantity + quantity);
			next.costCents = cents(position.costCents + trade.amountCents + trade.feesCents);
			next.feesCents = fees();
			next.taxesCents = taxes();
			return next;
		case 'sell':
		case 'transfer_out': {
			const costPart = remove(quantity);
			if (trade.type === 'sell') {
				next.realizedCents = cents(
					position.realizedCents + trade.amountCents - trade.feesCents - costPart
				);
			}
			next.feesCents = fees();
			next.taxesCents = taxes();
			return next;
		}
		case 'dividend':
			next.dividendsCents = cents(position.dividendsCents + trade.amountCents);
			next.feesCents = fees();
			next.taxesCents = taxes();
			return next;
		case 'fee': {
			// A fee paid in units (e.g. a network fee in Bitcoin): the units leave, their cost is
			// the fee. A fee in euros (depot fee) only counts as fee.
			if (quantity > 0n) {
				const costPart = remove(quantity);
				next.feesCents = fees(trade.amountCents + costPart);
			} else {
				next.feesCents = fees(trade.amountCents);
			}
			return next;
		}
		case 'tax':
			next.taxesCents = taxes(trade.amountCents);
			return next;
		case 'split': {
			const ratio = parseSplitRatio(trade.splitRatio);
			if (!ratio) throw new PositionError(tradesTexts.badSplit);
			next.quantity = toQuantity(divRound(position.quantity * BigInt(ratio[0]), BigInt(ratio[1])));
			return next;
		}
	}
}

type OrderedTrade = PositionTrade & {
	date: string;
	accountId: string;
	securityId: string | null;
	/** Both sides of a transfer between two depots have the same one. */
	transferId?: string | null;
};

const isSplit = (trade: PositionTrade) => trade.type === 'split';

const byDay = <T extends OrderedTrade>(trades: readonly T[], first: (trade: T) => boolean) =>
	[...trades].sort((a, b) =>
		a.date !== b.date ? (a.date < b.date ? -1 : 1) : Number(first(b)) - Number(first(a))
	);

/** Never more sold than held. */
function isPossible(trades: readonly PositionTrade[]): boolean {
	try {
		positionFrom(trades);
		return true;
	} catch (error) {
		if (error instanceof PositionError) return false;
		throw error;
	}
}

/** The transactions of one security in every depot that has a split of it. */
function splitDepots(trades: readonly OrderedTrade[]) {
	return [...new Set(trades.filter(isSplit).map((trade) => trade.accountId))].map((accountId) => {
		const own = trades.filter((trade) => trade.accountId === accountId);
		return {
			accountId,
			first: isPossible(byDay(own, isSplit)),
			entered: isPossible(byDay(own, () => false))
		};
	});
}

/**
 * How the splits of one security are ordered on their day, the same for all depots because
 * transfers connect them:
 * - `first`: before everything else, whenever they were entered. That day already trades in new
 *   shares, at the new price.
 * - `moved`: as entered, because on that day shares arrived from a depot without the split. Those
 *   were old shares.
 * - `impossible`: as entered, because more would be sold than held (sold in old shares).
 */
export function splitOrder(trades: readonly OrderedTrade[]): 'first' | 'moved' | 'impossible' {
	const depots = splitDepots(trades);
	const splitDays = new Set(trades.filter(isSplit).map((t) => `${t.accountId}|${t.date}`));
	const moved = trades.some(
		(out) =>
			out.type === 'transfer_out' &&
			out.transferId &&
			!splitDays.has(`${out.accountId}|${out.date}`) &&
			trades.some(
				(into) =>
					into.type === 'transfer_in' &&
					into.transferId === out.transferId &&
					splitDays.has(`${into.accountId}|${into.date}`)
			)
	);
	if (moved && depots.every((depot) => depot.entered)) return 'moved';
	return depots.every((depot) => depot.first) ? 'first' : 'impossible';
}

/**
 * Transactions in the order they count: by date, with the splits of a day where `splitOrder`
 * puts them. Expects the order of entry within a day and all depots of a security.
 */
export function splitsFirst<T extends OrderedTrade>(trades: readonly T[]): T[] {
	const keyOf = (trade: OrderedTrade) => `${trade.accountId}|${trade.securityId}`;
	const first = new Set<string>();
	for (const securityId of new Set(trades.filter(isSplit).map((trade) => trade.securityId))) {
		const own = trades.filter((trade) => trade.securityId === securityId);
		const order = splitOrder(own);
		for (const depot of splitDepots(own))
			// a depot that only works the other way must not stop the app
			if (order === 'first' || (!depot.entered && depot.first))
				first.add(`${depot.accountId}|${securityId}`);
	}
	return byDay(trades, (trade) => isSplit(trade) && first.has(keyOf(trade)));
}

/** Position after all transactions (which must be in chronological order). */
export function positionFrom(trades: readonly PositionTrade[]): Position {
	return trades.reduce(applyTrade, EMPTY_POSITION);
}

/** Average purchase price per share; null when nothing is held. */
export function averagePrice(position: Position): Price | null {
	return position.quantity > 0n ? priceFromTotal(position.costCents, position.quantity) : null;
}

export interface Valuation {
	valueCents: Cents;
	/** Unrealized gain: current value − cost basis. */
	gainCents: Cents;
	/** Gain relative to the cost basis in basis points; null without cost. */
	gainBp: number | null;
}

export function valuation(position: Position, priceEur: Price): Valuation {
	const value = valueCents(position.quantity, priceEur);
	const gain = cents(value - position.costCents);
	return { valueCents: value, gainCents: gain, gainBp: ratioBp(gain, position.costCents) };
}

/**
 * Converts a price in a foreign currency to EUR. `rateE6` is the ECB reference rate
 * (1 EUR = rate units of the currency), scaled by 1 000 000.
 */
export function priceInEur(price: Price, rateE6: number): Price {
	if (rateE6 <= 0) throw new RangeError('Exchange rate must be positive');
	return roundPrice(divRound(price * 1_000_000n, BigInt(rateE6)));
}

export interface TradeAmounts {
	quantity: Quantity | null;
	price: Price | null;
	amountCents: Cents | null;
}

/**
 * "Stück × Kurs oder Gesamtbetrag": from any two of quantity, price and total, the third
 * is calculated. Returns null when fewer than two are given.
 */
export function completeTradeAmounts(
	input: TradeAmounts,
	/** Decimals of the security, for a quantity calculated from total ÷ price. */
	decimals = 6
): Required<{ [K in keyof TradeAmounts]: NonNullable<TradeAmounts[K]> }> | null {
	const { quantity, price, amountCents: amount } = input;
	if (quantity !== null && quantity > 0n && price !== null && price > 0) {
		return { quantity, price, amountCents: amount ?? valueCents(quantity, price) };
	}
	if (quantity !== null && quantity > 0n && amount !== null) {
		return { quantity, price: priceFromTotal(amount, quantity), amountCents: amount };
	}
	if (price !== null && price > 0 && amount !== null) {
		return {
			quantity: quantityFromTotal(amount, price, decimals),
			price,
			amountCents: amount
		};
	}
	return null;
}

/**
 * The form for an existing transaction sends quantity, price and total, although usually only
 * one of them was corrected. The value that no longer fits is dropped (null) and calculated
 * anew by `completeTradeAmounts`: normally the total, for the fixed amount of a savings plan the
 * price or quantity; a corrected total changes the price.
 */
export function editedTradeAmounts(
	before: TradeAmounts,
	input: TradeAmounts,
	fixedAmount = false
): TradeAmounts {
	const { quantity, price, amountCents } = input;
	if (quantity === null || price === null || amountCents === null) return input;
	const newQuantity = quantity !== before.quantity;
	const newPrice = price !== before.price;
	if (amountCents !== before.amountCents) {
		if (newQuantity && newPrice) return input;
		return newPrice ? { ...input, quantity: null } : { ...input, price: null };
	}
	if (!newQuantity && !newPrice) return input;
	if (!fixedAmount || (newQuantity && newPrice)) return { ...input, amountCents: null };
	return newQuantity ? { ...input, price: null } : { ...input, quantity: null };
}

/** What each value would be if the other two are right (null: that gives nothing usable). */
export interface TradeConflict {
	quantity: Quantity | null;
	price: Price | null;
	amountCents: Cents;
}

/**
 * Quantity, price and total are all given but do not belong together (1 × 10 € is not 50 €).
 * Differences from rounding are fine: half of the last decimal of price and quantity, and 0.5 %
 * for a price that was typed with fewer decimals than on the statement.
 */
export function tradeConflict(input: TradeAmounts, decimals = 6): TradeConflict | null {
	const { quantity, price, amountCents: amount } = input;
	if (quantity === null || price === null || amount === null) return null;
	if (quantity <= 0n || price <= 0 || amount < 0) return null; // refused with a message anyway
	const attempt = <T>(calculate: () => T): T | null => {
		try {
			return calculate();
		} catch (error) {
			if (error instanceof RangeError) return null;
			throw error;
		}
	};
	return attempt(() => {
		const value = valueCents(quantity, price);
		const lastDecimal = 10n ** BigInt(QUANTITY_SCALE - decimals);
		const rounding =
			valueCents(quantity, priceStep(price)) + valueCents(lastDecimal as Quantity, price);
		const allowed = 1 + Math.ceil(rounding / 2) + Math.ceil(Math.max(value, amount) / 200);
		if (Math.abs(value - amount) <= allowed) return null;
		const units = attempt(() => quantityFromTotal(amount, price, decimals));
		return {
			amountCents: value,
			price: attempt(() => priceFromTotal(amount, quantity)) || null,
			quantity: units || null
		};
	});
}

/**
 * Effect of a transaction on the cash account: negative = money leaves.
 * Buying costs price + fees + taxes; selling and dividends pay out what is left after them.
 */
export function cashEffect(
	trade: Pick<PositionTrade, 'type' | 'amountCents' | 'feesCents' | 'taxesCents'>
): Cents {
	switch (trade.type) {
		case 'buy':
			return cents(-(trade.amountCents + trade.feesCents + trade.taxesCents));
		case 'sell':
		case 'dividend':
			return cents(trade.amountCents - trade.feesCents - trade.taxesCents);
		case 'fee':
		case 'tax':
			return cents(-trade.amountCents || 0);
		default:
			return cents(0);
	}
}
