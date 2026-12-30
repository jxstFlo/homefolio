/**
 * Exact decimal helpers on scaled integers. No floating point arithmetic is used anywhere:
 * values are parsed from strings digit by digit and calculated with BigInt.
 */
import { language, type Language } from '../i18n/language.ts';

/** How numbers are written: 1.234,56 in German, 1,234.56 in English. */
const NOTATION: Record<Language, { decimal: ',' | '.'; group: ',' | '.' }> = {
	de: { decimal: ',', group: '.' },
	en: { decimal: '.', group: ',' }
};

/** The sign before the decimals in the current language. */
export function decimalSign(notation: Language = language()): ',' | '.' {
	return NOTATION[notation].decimal;
}

/** Divides two BigInts and rounds half away from zero ("kaufmännisch runden"). */
export function divRound(numerator: bigint, denominator: bigint): bigint {
	if (denominator === 0n) throw new RangeError('Division by zero');
	const negative = numerator < 0n !== denominator < 0n;
	const n = numerator < 0n ? -numerator : numerator;
	const d = denominator < 0n ? -denominator : denominator;
	const quotient = (n * 2n + d) / (d * 2n);
	return negative ? -quotient : quotient;
}

/** Converts a BigInt to a number and guarantees that no precision was lost. */
export function toSafeInteger(value: bigint): number {
	const result = Number(value);
	if (!Number.isSafeInteger(result)) throw new RangeError(`Value out of safe range: ${value}`);
	return result;
}

export function assertSafeInteger(value: number, label: string): void {
	if (!Number.isSafeInteger(value)) {
		throw new TypeError(`${label} must be a safe integer, got ${value}`);
	}
}

// thousands never start with a zero: "0.125" and "0,125" are an eighth in every language
const GROUPED = { '.': /^[1-9]\d{0,2}(\.\d{3})+$/, ',': /^[1-9]\d{0,2}(,\d{3})+$/ };
/** Exactly one group, e.g. "1,234" */
const ONE_GROUP = /^[+-]?[1-9]\d{0,2},\d{3}$/;
const PLAIN = /^\d+$/;

const compact = (input: string) => input.replace(/[\s\u00a0\u202f€]/g, '').replace(/\u2212/g, '-');

/**
 * "1,234" shares in English: 1234, or 1.234 typed with the comma one is used to from Germany? With
 * more than two decimals both are possible, so the app asks instead of guessing. German has always
 * read "1.234" as 1234 and keeps doing so.
 */
export function isUnclearNumber(input: string, notation: Language = language()): boolean {
	return notation === 'en' && ONE_GROUP.test(compact(input));
}

/**
 * Parses user input ("1.234,56" in German, "1,234.56" in English) into an integer scaled by
 * 10^scale. Returns null when the input is not a valid number or has more decimals than `scale`.
 *
 * Accepted in German: "12", "12,5", "1.234,56", "-3,50", "+3,50", "3,50 €", and – because some
 * numeric keypads only offer a dot – "3.5" / "3.50" (a single dot that is not a
 * thousands separator is read as decimal separator). In English the same with both signs swapped,
 * except that numbers which could mean two things are refused (`isUnclearNumber`).
 *
 * `notation`: for text that does not come from the app itself (iPhone shortcuts, files), so that it
 * means the same whatever language the app speaks.
 */
export function parseDecimal(
	input: string,
	scale: number,
	notation: Language = language()
): number | null {
	const scaled = parseDecimalBig(input, scale, notation);
	if (scaled === null) return null;
	const result = Number(scaled);
	return Number.isSafeInteger(result) ? result : null;
}

/** Like `parseDecimal`, but without upper limit (BigInt) – for quantities with 18 decimals. */
export function parseDecimalBig(
	input: string,
	scale: number,
	notation: Language = language()
): bigint | null {
	const { decimal, group } = NOTATION[notation];
	const grouped = GROUPED[group];
	let text = compact(input);
	if (text === '') return null;
	if (scale > 2 && isUnclearNumber(text, notation)) return null;

	let negative = false;
	if (text.startsWith('-') || text.startsWith('+')) {
		negative = text.startsWith('-');
		text = text.slice(1);
	}

	let integerPart: string;
	let fractionPart = '';
	const decimalIndex = text.indexOf(decimal);
	if (decimalIndex !== -1) {
		integerPart = text.slice(0, decimalIndex);
		fractionPart = text.slice(decimalIndex + 1);
		if (integerPart === '') integerPart = '0';
		if (grouped.test(integerPart)) integerPart = integerPart.replaceAll(group, '');
	} else if (grouped.test(text)) {
		integerPart = text.replaceAll(group, '');
	} else if (text.includes(group)) {
		const parts = text.split(group);
		if (parts.length !== 2) return null;
		integerPart = parts[0] === '' ? '0' : parts[0];
		fractionPart = parts[1];
	} else {
		integerPart = text;
	}

	if (!PLAIN.test(integerPart)) return null;
	if (fractionPart !== '' && !PLAIN.test(fractionPart)) return null;
	if (decimalIndex !== -1 && fractionPart === '') return null;
	if (fractionPart.length > scale) return null;

	const scaled = BigInt(integerPart + fractionPart.padEnd(scale, '0'));
	return negative ? -scaled : scaled;
}

export interface FormatOptions {
	/** Minimum number of decimals shown (trailing zeros beyond this are trimmed). */
	minDecimals: number;
	/** Show a leading "+" for positive values. */
	signed?: boolean;
	/** Signs between the thousands (default: yes). */
	grouping?: boolean;
	/** Only for files and other programs; the app itself uses its current language. */
	notation?: Language;
}

/** Formats an integer scaled by 10^scale, e.g. 123456 (scale 2) → "1.234,56" (English "1,234.56"). */
export function formatDecimal(value: number, scale: number, options: FormatOptions): string {
	assertSafeInteger(value, 'value');
	return formatDecimalBig(BigInt(value), scale, options);
}

/** Like `formatDecimal` for BigInt values of any size. */
export function formatDecimalBig(value: bigint, scale: number, options: FormatOptions): string {
	const digits = (value < 0n ? -value : value).toString().padStart(scale + 1, '0');
	const integerPart = digits.slice(0, digits.length - scale);
	let fractionPart = scale > 0 ? digits.slice(-scale) : '';
	while (fractionPart.length > options.minDecimals && fractionPart.endsWith('0')) {
		fractionPart = fractionPart.slice(0, -1);
	}
	const { decimal, group } = NOTATION[options.notation ?? language()];
	const grouped =
		options.grouping === false ? integerPart : integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, group);
	const sign = value < 0n ? '-' : value > 0n && options.signed ? '+' : '';
	return sign + grouped + (fractionPart ? decimal + fractionPart : '');
}
