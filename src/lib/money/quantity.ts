import { language } from '../i18n/language.ts';
import { formatDecimalBig, parseDecimalBig } from './decimal.ts';

declare const quantityBrand: unique symbol;

/**
 * A number of units (shares, coins, grams …) as BigInt in 10^-18: 1 unit = 10^18.
 * 18 decimals cover the smallest unit of Ether ("wei"); Bitcoin needs 8 ("satoshi").
 * Stored in SQLite as TEXT (an integer without decimals), because 10^18 × units does not fit
 * into a 64-bit INTEGER for more than about 9 units. Never a floating point number.
 */
export type Quantity = bigint & { readonly [quantityBrand]: true };

/** Decimals of the internal scale. */
export const QUANTITY_SCALE = 18;
export const ONE_UNIT = 10n ** 18n;

/** Decimals a security allows for input (securities.quantity_decimals). */
export const DEFAULT_DECIMALS = 6;
export const CRYPTO_DECIMALS = 8;
export const MAX_DECIMALS = 18;

export function quantity(value: bigint): Quantity {
	if (typeof value !== 'bigint') throw new TypeError(`Quantity must be a bigint, got ${value}`);
	return value as Quantity;
}

export const ZERO_QUANTITY = quantity(0n);

/** Whole units, e.g. `units(10)` = 10 shares. */
export function units(count: number): Quantity {
	if (!Number.isSafeInteger(count)) throw new TypeError(`Units must be an integer, got ${count}`);
	return quantity(BigInt(count) * ONE_UNIT);
}

/** Former scale (millionths, until December 2026) → Quantity, exact. */
export function fromMicro(micro: number): Quantity {
	if (!Number.isSafeInteger(micro)) throw new TypeError(`Micro must be an integer, got ${micro}`);
	return quantity(BigInt(micro) * 10n ** 12n);
}

export function addQuantity(a: Quantity, b: Quantity): Quantity {
	return quantity(a + b);
}

export function subQuantity(a: Quantity, b: Quantity): Quantity {
	return quantity(a - b);
}

function checkDecimals(decimals: number): void {
	if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DECIMALS) {
		throw new RangeError(`Decimals must be 0…${MAX_DECIMALS}, got ${decimals}`);
	}
}

/**
 * Parses "1,5" or "0,000000000000000001" into a Quantity. At most `decimals` decimals are
 * allowed (6 for shares, 8 for Bitcoin, 18 for Ether); more → null.
 */
export function parseQuantity(input: string, decimals: number = MAX_DECIMALS): Quantity | null {
	checkDecimals(decimals);
	const scaled = parseDecimalBig(input, decimals);
	return scaled === null ? null : quantity(scaled * 10n ** BigInt(QUANTITY_SCALE - decimals));
}

/** Formats without trailing zeros: 1,5 units → "1,5"; up to 18 decimals. */
export function formatQuantity(value: Quantity): string {
	return formatDecimalBig(value, QUANTITY_SCALE, { minDecimals: 0 });
}

/** For input fields: always readable by `parseQuantity`, so in English without "1,234". */
export function quantityInput(value: Quantity): string {
	return formatDecimalBig(value, QUANTITY_SCALE, {
		minDecimals: 0,
		grouping: language() !== 'en'
	});
}

/** Rounds to `decimals` decimals, half away from zero. */
export function roundQuantity(value: Quantity, decimals: number): Quantity {
	checkDecimals(decimals);
	const step = 10n ** BigInt(QUANTITY_SCALE - decimals);
	const negative = value < 0n;
	const abs = negative ? -value : value;
	const rounded = ((abs * 2n + step) / (step * 2n)) * step;
	return quantity(negative ? -rounded : rounded);
}

/** For the database (TEXT column): the scaled integer as decimal digits. */
export function quantityToText(value: Quantity): string {
	return value.toString();
}

export function quantityFromText(text: string): Quantity {
	if (!/^-?\d+$/.test(text)) throw new TypeError(`Not a stored quantity: ${text}`);
	return quantity(BigInt(text));
}
