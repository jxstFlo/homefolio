import { language, type Language } from '../i18n/language.ts';
import {
	assertSafeInteger,
	divRound,
	formatDecimal,
	parseDecimal,
	toSafeInteger
} from './decimal.ts';

declare const centsBrand: unique symbol;

/** An amount of money in euro cents. Always an integer, never a float. */
export type Cents = number & { readonly [centsBrand]: true };

/** Marks an integer as cents. Throws if the value is not a safe integer. */
export function cents(value: number): Cents {
	assertSafeInteger(value, 'Cents');
	return value as Cents;
}

export const ZERO_CENTS = cents(0);

export function addCents(...amounts: Cents[]): Cents {
	return sumCents(amounts);
}

export function subCents(a: Cents, b: Cents): Cents {
	return cents(a - b);
}

export function sumCents(amounts: Iterable<Cents>): Cents {
	let total = 0;
	for (const amount of amounts) total += amount;
	return cents(total);
}

export function negateCents(amount: Cents): Cents {
	return cents(amount === 0 ? 0 : -amount);
}

export function absCents(amount: Cents): Cents {
	return cents(Math.abs(amount));
}

/**
 * Multiplies an amount by the fraction numerator/denominator and rounds half away from zero.
 * Example: 19 % of 10,00 € → mulCents(cents(1000), 19, 100) = 190.
 */
export function mulCents(amount: Cents, numerator: number, denominator = 1): Cents {
	assertSafeInteger(numerator, 'numerator');
	assertSafeInteger(denominator, 'denominator');
	return cents(toSafeInteger(divRound(BigInt(amount) * BigInt(numerator), BigInt(denominator))));
}

/**
 * Distributes an amount according to integer weights without losing or inventing a cent
 * (largest remainder method). The parts always add up to `total`.
 * Example: 100,00 € by weights [1, 1, 1] → 33,34 € · 33,33 € · 33,33 €.
 */
export function allocateCents(total: Cents, weights: readonly number[]): Cents[] {
	if (weights.length === 0) throw new RangeError('At least one weight is required');
	let weightSum = 0n;
	for (const weight of weights) {
		assertSafeInteger(weight, 'weight');
		if (weight < 0) throw new RangeError('Weights must not be negative');
		weightSum += BigInt(weight);
	}
	if (weightSum === 0n) throw new RangeError('Weights must not all be zero');

	const sign = total < 0 ? -1 : 1;
	const absolute = BigInt(Math.abs(total));
	const parts = weights.map((weight) => (absolute * BigInt(weight)) / weightSum);
	const remainders = weights.map((weight, index) => ({
		index,
		remainder: (absolute * BigInt(weight)) % weightSum
	}));
	let leftover = absolute - parts.reduce((sum, part) => sum + part, 0n);
	remainders.sort((a, b) =>
		a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1
	);
	for (let i = 0; leftover > 0n; i++, leftover--) {
		parts[remainders[i].index] += 1n;
	}
	return parts.map((part) => cents(sign * toSafeInteger(part) || 0));
}

/** Splits an amount into `count` parts that differ by at most one cent. */
export function splitCentsEvenly(total: Cents, count: number): Cents[] {
	if (!Number.isInteger(count) || count < 1) throw new RangeError('count must be at least 1');
	return allocateCents(total, new Array<number>(count).fill(1));
}

/**
 * Share of `part` in `whole` in basis points (1 % = 100 bp), rounded half away from zero.
 * Returns null when `whole` is zero. Example: 250,00 € of 1.000,00 € → 2500 bp.
 */
export function ratioBp(part: Cents, whole: Cents): number | null {
	if (whole === 0) return null;
	return toSafeInteger(divRound(BigInt(part) * 10_000n, BigInt(whole)));
}

/** Largest amount for one entry (1 billion €): sums over many years still stay exact integers. */
export const MAX_AMOUNT_CENTS = 100_000_000_000;

/** Parses "1.234,56" (English "1,234.56") into cents. Returns null for invalid input. */
export function parseCents(input: string, notation?: Language): Cents | null {
	const value = parseDecimal(input, 2, notation);
	return value === null ? null : cents(value);
}

export interface FormatCentsOptions {
	/** Show a leading "+" for positive amounts. */
	signed?: boolean;
	/** Append the currency symbol (default true). */
	symbol?: boolean;
	/** For whole euros: "1.235 €" instead of "1.235,00 €". */
	whole?: boolean;
	/** Only for files and other programs; the app itself uses its current language. */
	notation?: Language;
}

/** Puts the currency where it belongs: "-12,50 €" in German, "-€12.50" and "USD 12.50" in English. */
export function withCurrency(
	text: string,
	symbol: string,
	notation: Language = language()
): string {
	if (notation === 'de') return `${text}\u00a0${symbol}`;
	const [, sign, digits] = /^([+-]?)(.*)$/.exec(text)!;
	return `${sign}${symbol}${/[A-Za-z]$/.test(symbol) ? '\u00a0' : ''}${digits}`;
}

/** "12,34 %" in German, "12.34%" in English. */
export function withPercent(text: string): string {
	return language() === 'de' ? `${text}\u00a0%` : `${text}%`;
}

/** Formats cents: 123456 → "1.234,56 €" (with a non-breaking space), in English "€1,234.56". */
export function formatCents(amount: Cents, options: FormatCentsOptions = {}): string {
	const { signed, notation } = options;
	const text = formatDecimal(amount, 2, { minDecimals: options.whole ? 0 : 2, signed, notation });
	return options.symbol === false ? text : withCurrency(text, '€', notation);
}

/** Formats basis points as percent: 1234 → "12,34 %", in English "12.34%". */
export function formatPercentBp(bp: number, options: { signed?: boolean } = {}): string {
	return withPercent(formatDecimal(bp, 2, { minDecimals: 2, signed: options.signed }));
}
