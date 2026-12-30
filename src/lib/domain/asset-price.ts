// Sachwerte mit Preisbindung: an asset whose value follows a market price – precious metals
// (gold, silver, platinum, palladium) or any ticker. Value =
//   quantity (in the unit of the price) × fineness × price in EUR × (1 + premium).
// Everything is calculated on scaled integers with BigInt; nothing here uses floating point.

import { addDays, diffDays } from '../dates.ts';
import { t } from '#lib/i18n/assets/index.ts';
import { cents, type Cents } from '../money/index.ts';
import {
	divRound,
	formatDecimal,
	isUnclearNumber,
	parseDecimal,
	toSafeInteger
} from '../money/decimal.ts';
import { PRICE_PER_CENT, roundPrice, type Price } from '../money/price.ts';
import { ONE_UNIT, quantity, type Quantity } from '../money/quantity.ts';

export const ASSET_UNITS = ['oz', 'g', 'kg', 'piece'] as const;
export type AssetUnit = (typeof ASSET_UNITS)[number];

export const ASSET_UNIT_LABELS: Record<AssetUnit, string> = {
	get oz() {
		return t.units.oz;
	},
	get g() {
		return t.units.g;
	},
	get kg() {
		return t.units.kg;
	},
	get piece() {
		return t.units.piece;
	}
};

/** Short form after a number: "2 Unzen", "100 g", "1 kg", "3 Stück". */
export function unitShort(unit: AssetUnit, plural = true): string {
	if (unit === 'oz') return plural ? t.short.ounces : t.short.ounce;
	if (unit === 'piece') return plural ? t.short.pieces : t.short.piece;
	return unit;
}

/** Weight of one unit in 1/10.000.000 gram. 1 Feinunze (troy ounce) = 31,1034768 g. */
const GRAMS_E7: Record<Exclude<AssetUnit, 'piece'>, bigint> = {
	oz: 311_034_768n,
	g: 10_000_000n,
	kg: 10_000_000_000n
};

export const METALS = {
	gold: {
		get label() {
			return t.metals.gold;
		},
		symbol: 'GC=F'
	},
	silver: {
		get label() {
			return t.metals.silver;
		},
		symbol: 'SI=F'
	},
	platinum: {
		get label() {
			return t.metals.platinum;
		},
		symbol: 'PL=F'
	},
	palladium: {
		get label() {
			return t.metals.palladium;
		},
		symbol: 'PA=F'
	}
} as const;
export type Metal = keyof typeof METALS;
export const PRICE_SOURCES = ['gold', 'silver', 'platinum', 'palladium', 'ticker'] as const;
export type PriceSource = (typeof PRICE_SOURCES)[number];

/**
 * The metal prices come as US dollars per troy ounce (futures of the COMEX, ticker `GC=F` …)
 * and are converted to EUR with the ECB rate of the same day.
 */
export const METAL_CURRENCY = 'USD';
export const METAL_PRICE_UNIT: AssetUnit = 'oz';

export function isMetal(source: PriceSource): source is Metal {
	return source !== 'ticker';
}

/** A quantity can only be converted between weights, or from pieces to pieces. */
export function unitsCompatible(unit: AssetUnit, priceUnit: AssetUnit): boolean {
	return (unit === 'piece') === (priceUnit === 'piece');
}

export interface PriceLink {
	/** With `changes`: the quantity at the start. */
	quantity: Quantity;
	unit: AssetUnit;
	/** Unit the price refers to (troy ounce for metals). */
	priceUnit: AssetUnit;
	/** Fineness in 1/10.000 (999,9 ‰ = 9.999); null = pure / not applicable. */
	finenessE4: number | null;
	/** Premium (positive) or discount (negative) in basis points (5 % = 500). */
	premiumBp: number;
}

/** More (+) or less (−) of an asset from `date` on, e.g. another ounce of gold. */
export interface QuantityChange {
	date: string;
	quantity: Quantity;
	unit: AssetUnit;
}

/** 1 kg → 1.000 g; null between a weight and pieces. */
export function convertQuantity(value: Quantity, from: AssetUnit, to: AssetUnit): Quantity | null {
	if (from === to) return value;
	if (from === 'piece' || to === 'piece') return null;
	return quantity(divRound(value * GRAMS_E7[from], GRAMS_E7[to]));
}

/** Quantity at the end of `date` in the unit of the link: the start plus all changes until then. */
export function quantityOn(
	link: Pick<PriceLink, 'quantity' | 'unit'>,
	changes: readonly QuantityChange[],
	date: string
): Quantity {
	let total: bigint = link.quantity;
	for (const change of changes)
		if (change.date <= date)
			total += convertQuantity(change.quantity, change.unit, link.unit) ?? 0n;
	return quantity(total);
}

/** 100 % = 10.000 */
export const FULL_E4 = 10_000;

/** 1.000 billion euros: far above any real value, and sums of such values still are exact. */
const MAX_VALUE_CENTS = 100_000_000_000_000n;

/**
 * Value in cents for a price in EUR per `priceUnit`; null when the units do not fit or the value
 * is absurdly high (a mistyped quantity or price must not stop the app).
 *
 * cents = quantity / 10^18 × (g per unit / g per price unit) × fineness / 10^4
 *         × price / 10^12 × (10^4 + premium_bp) / 10^4 × 100
 */
export function linkedValueCents(link: PriceLink, priceEur: Price): Cents | null {
	if (!unitsCompatible(link.unit, link.priceUnit)) return null;
	const [convNum, convDen] =
		link.unit === 'piece'
			? [1n, 1n]
			: [
					GRAMS_E7[link.unit as Exclude<AssetUnit, 'piece'>],
					GRAMS_E7[link.priceUnit as Exclude<AssetUnit, 'piece'>]
				];
	const fineness = BigInt(link.finenessE4 ?? FULL_E4);
	const premium = BigInt(FULL_E4 + link.premiumBp);
	const numerator = link.quantity * convNum * fineness * priceEur * premium;
	// 10^18 (quantity) × 10^4 (fineness) × 10^10 (price of one cent) × 10^4 (premium)
	const denominator = ONE_UNIT * 10_000n * PRICE_PER_CENT * 10_000n * convDen;
	const value = divRound(numerator, denominator);
	return value > MAX_VALUE_CENTS ? null : cents(toSafeInteger(value));
}

/** Largest quantity of an asset: 1 million of a weight, 1 million million pieces (cheap coins). */
export const maxQuantity = (unit: AssetUnit): bigint =>
	(unit === 'piece' ? 1_000_000_000_000n : 1_000_000n) * ONE_UNIT;

/** "999,9" (‰) → 9.999; "585" → 5.850; empty → null. Between 0 and 1.000 ‰. */
export function parseFineness(input: string): number | null | undefined {
	const text = input.replace('‰', '').trim();
	if (text === '') return null;
	const value = parseDecimal(text, 1);
	if (value === null || value <= 0 || value > FULL_E4) return undefined;
	return value;
}

/** "5" → 500 bp, "-2,5" → -250 bp; empty → 0. More than -100 % is not possible. */
export function parsePremium(input: string): number | undefined {
	const text = input.replace('%', '').trim();
	if (text === '') return 0;
	// more than 100 % is allowed here, so nothing else would stop "1,125" from becoming 1125 %
	if (isUnclearNumber(text)) return undefined;
	const value = parseDecimal(text, 2);
	if (value === null || value <= -FULL_E4 || value > 100 * FULL_E4) return undefined;
	return value;
}

/** 9.999 → "999,9"; 5.850 → "585" (input form). */
export function formatFineness(finenessE4: number | null): string {
	return finenessE4 === null ? '' : formatDecimal(finenessE4, 1, { minDecimals: 0 });
}

/** 500 → "5"; -250 → "-2,5"; 0 → "" (input form). */
export function formatPremium(premiumBp: number): string {
	return premiumBp === 0 ? '' : formatDecimal(premiumBp, 2, { minDecimals: 0 });
}

export interface DatedPrice {
	date: string;
	close: Price;
}

export interface DatedRate {
	date: string;
	rateE6: number;
}

export interface DatedValue {
	date: string;
	valueCents: Cents;
}

/** Price in EUR on `date`: the last price on or before it, converted with the last rate. */
export function eurPriceOn(
	pricesAsc: readonly DatedPrice[],
	ratesAsc: readonly DatedRate[] | null,
	date: string
): Price | null {
	const price = lastOnOrBefore(pricesAsc, date);
	if (!price) return null;
	if (ratesAsc === null) return price.close;
	const rate = lastOnOrBefore(ratesAsc, date);
	if (!rate || rate.rateE6 <= 0) return null;
	return roundPrice(divRound(price.close * 1_000_000n, BigInt(rate.rateE6)));
}

function lastOnOrBefore<T extends { date: string }>(sorted: readonly T[], date: string): T | null {
	let low = 0;
	let high = sorted.length - 1;
	let found: T | null = null;
	while (low <= high) {
		const middle = (low + high) >> 1;
		if (sorted[middle].date <= date) {
			found = sorted[middle];
			low = middle + 1;
		} else high = middle - 1;
	}
	return found;
}

/**
 * Value of a price-linked asset for every day from `start` to `to`:
 * - a manual valuation counts for its own day (it wins over the price),
 * - otherwise the price of that day (or the last one before) decides,
 * - before the first price: the last manual valuation, else the start value.
 */
export function linkedDailyValues(input: {
	link: PriceLink;
	changes?: readonly QuantityChange[];
	start: string;
	to: string;
	startValueCents: Cents;
	prices: readonly DatedPrice[];
	/** null for a price in EUR. */
	rates: readonly DatedRate[] | null;
	valuations: readonly DatedValue[];
}): DatedValue[] {
	const manual = new Map(input.valuations.map((v) => [v.date, v.valueCents]));
	const valuationsAsc = [...input.valuations].sort((a, b) => (a.date < b.date ? -1 : 1));
	const result: DatedValue[] = [];
	for (let date = input.start; date <= input.to; date = addDays(date, 1)) {
		const own = manual.get(date);
		if (own !== undefined) {
			result.push({ date, valueCents: own });
			continue;
		}
		const price = eurPriceOn(input.prices, input.rates, date);
		const held = input.changes?.length
			? { ...input.link, quantity: quantityOn(input.link, input.changes, date) }
			: input.link;
		const value = price === null ? null : linkedValueCents(held, price);
		result.push({
			date,
			valueCents: value ?? lastOnOrBefore(valuationsAsc, date)?.valueCents ?? input.startValueCents
		});
	}
	return result;
}

export interface DatedAmount {
	date: string;
	amountCents: number;
}

/** Longest time between paying for metal and entering it. */
export const MAX_PAYMENT_DAYS = 31;

/**
 * Buying more of an asset is no gain, and paying for it is no loss. The value only follows the
 * quantity, so money moved to the asset would otherwise look lost and the metal look won.
 *
 * `changes`: what each change of the quantity was worth on its day (negative: sold).
 * `payments`: money moved to the asset (negative: from it).
 * `flows`: what to leave out of the change of the net worth, per day.
 * `unmatched`: payments for which no quantity was entered.
 *
 * A change and the nearest payment that fits (at most 31 days apart and 25 % off the value)
 * belong together: then only the difference counts, e.g. the premium of the dealer.
 */
export function purchaseFlows(
	changes: readonly DatedAmount[],
	payments: readonly DatedAmount[]
): { flows: DatedAmount[]; unmatched: DatedAmount[] } {
	const pairs = changes
		.flatMap((change) => payments.map((payment) => ({ change, payment })))
		.filter(({ change, payment }) => {
			const value = change.amountCents;
			return (
				Math.abs(diffDays(change.date, payment.date)) <= MAX_PAYMENT_DAYS &&
				Math.abs(value - payment.amountCents) * 4 <= Math.abs(value)
			);
		})
		.sort(
			(a, b) =>
				Math.abs(diffDays(a.change.date, a.payment.date)) -
				Math.abs(diffDays(b.change.date, b.payment.date))
		);
	const done = new Set<DatedAmount>();
	const flows: DatedAmount[] = [];
	for (const { change, payment } of pairs) {
		if (done.has(change) || done.has(payment)) continue;
		done.add(change).add(payment);
		if (change.date === payment.date) continue;
		// between the two days the money is under way; the difference counts on the later day
		const paidFirst = payment.date < change.date;
		const amountCents = paidFirst ? -payment.amountCents : change.amountCents;
		flows.push(
			{ date: paidFirst ? payment.date : change.date, amountCents },
			{ date: paidFirst ? change.date : payment.date, amountCents: -amountCents }
		);
	}
	const alone = payments.filter((payment) => !done.has(payment));
	const others = changes.filter((change) => !done.has(change));
	for (const change of others) flows.push({ ...change });
	for (const { date, amountCents } of alone) flows.push({ date, amountCents: -amountCents });
	// one payment for two entries or a high premium: the quantity is there, it only does not fit
	const unmatched = alone.filter(
		(payment) =>
			!others.some(
				(change) =>
					Math.abs(diffDays(change.date, payment.date)) <= MAX_PAYMENT_DAYS &&
					Math.sign(change.amountCents) === Math.sign(payment.amountCents)
			)
	);
	return { flows, unmatched };
}
