import { cents, withCurrency, type Cents } from './cents.ts';
import {
	assertSafeInteger,
	divRound,
	formatDecimalBig,
	parseDecimalBig,
	toSafeInteger
} from './decimal.ts';
import { quantity, QUANTITY_SCALE, roundQuantity, type Quantity } from './quantity.ts';

declare const priceBrand: unique symbol;

/**
 * A price per unit in 10^-12 of the currency unit: 1,00 € = 1_000_000_000_000n. Prices from 1 €
 * on have at most four decimals, below that up to twelve (coins like Shiba Inu cost 0,000005 €).
 */
export type Price = bigint & { readonly [priceBrand]: true };

const PRICE_SCALE = 12;
const ONE = 10n ** 12n;
/** 1/10_000, the last decimal of a normal price */
const E4 = 10n ** 8n;

/** One cent as a price: cents × this = the same amount in the scale of a price. */
export const PRICE_PER_CENT = 10n ** 10n;

/** cents = quantity (10^-18) × price (10^-12) / 10^28 */
export const VALUE_DIVISOR = 10n ** 28n;

/** A price from 1/10_000 of the currency unit: priceE4(1_234_500) = 123,45 €. */
export function priceE4(value: number): Price {
	assertSafeInteger(value, 'PriceE4');
	return (BigInt(value) * E4) as Price;
}

const checked = (value: bigint): Price => {
	toSafeInteger(value / E4); // larger prices do not fit into the database
	return value as Price;
};

/**
 * Rounds a calculated or loaded price: four decimals from 1 € on, six significant digits below
 * (but never less than four decimals), e.g. 0,333333 or 0,00000491234.
 */
export function roundPrice(value: bigint): Price {
	const size = value < 0n ? -value : value;
	let step = E4;
	if (size < ONE) for (; step > 1n && size < step * 100_000n; step /= 10n);
	return checked(divRound(value, step) * step);
}

/** Smallest step of a price at its size, for tolerances: 0,0001 € or finer below 1 €. */
export function priceStep(price: Price): Price {
	let step = E4;
	while (step > 1n && price % step !== 0n) step /= 10n;
	return step as Price;
}

/** Parses "123,4567" or "0,000004915": four decimals, below 1 € up to twelve. */
export function parsePrice(input: string): Price | null {
	const value = parseDecimalBig(input, PRICE_SCALE);
	if (value === null || !Number.isSafeInteger(Number(value / E4))) return null;
	if (value % E4 !== 0n && (value >= ONE || value <= -ONE)) return null;
	return value as Price;
}

/** Price from an external number (float): turned into an exact, rounded price right here. */
export function priceFromFloat(value: number): Price | null {
	if (!Number.isFinite(value) || value < 0 || value >= 1e11) return null;
	const [whole, fraction] = value.toFixed(PRICE_SCALE).split('.');
	return roundPrice(BigInt(whole + fraction));
}

/** Formats a price with at least two decimals: "123,45 €", "0,000004915 €" (English "€123.45"). */
export function formatPrice(price: Price, currencySymbol: string | null = '€'): string {
	const text = formatDecimalBig(price, PRICE_SCALE, { minDecimals: 2 });
	return currencySymbol ? withCurrency(text, currencySymbol) : text;
}

/**
 * How a price is stored: in 1/10_000, plus the exact value in 10^-12 only when that is not
 * enough. Both are integers without loss, because only prices below 1 € have more decimals.
 */
export function priceColumns(price: Price): { e4: number; e12: number | null } {
	return {
		e4: toSafeInteger(divRound(price, E4)),
		e12: price % E4 === 0n ? null : toSafeInteger(price)
	};
}

/** Reads a stored price; prices saved before December 2026 have no exact value (null). */
export function priceFromColumns(e4: number, e12: number | null | undefined): Price {
	return typeof e12 === 'number' ? (BigInt(e12) as Price) : priceE4(e4);
}

/** Value of a position in cents: quantity × price, rounded half away from zero. */
export function valueCents(amount: Quantity, price: Price): Cents {
	return cents(toSafeInteger(divRound(amount * price, VALUE_DIVISOR)));
}

/** Price per unit when a total amount bought a given quantity (e.g. savings plan execution). */
export function priceFromTotal(total: Cents, amount: Quantity): Price {
	if (amount === 0n) throw new RangeError('Quantity must not be zero');
	return roundPrice(divRound(BigInt(total) * VALUE_DIVISOR, amount));
}

/**
 * Number of units a total amount buys at a given price (e.g. savings plan execution),
 * rounded to the decimals the security allows (6 for shares, 8 for Bitcoin …).
 */
export function quantityFromTotal(total: Cents, price: Price, decimals = 6): Quantity {
	if (price === 0n) throw new RangeError('Price must not be zero');
	const step = 10n ** BigInt(QUANTITY_SCALE - decimals);
	const steps = divRound(BigInt(total) * VALUE_DIVISOR, price * step);
	return roundQuantity(quantity(steps * step), decimals);
}
