import { language, type Language } from '../i18n/language.ts';

/** „1.234,56“, „-12,5“, „10 000“, also shortened: „10k“, „10 Tsd.“ */
const NUMBER_DE = String.raw`[+\-−]?(?:(?<!\d)\d{1,3}(?:[ \u00a0]\d{3})+(?!\d)|\d[\d.]*)(?:,(?:\d+|[-–]+))?(?:\s?(?:k|Tsd\.?|Mio\.?))?`;

/**
 * "1,234.56", "10k", "2 million". Names typed by the user may still be written the German way, so
 * points and commas count in any order; hiding a digit too many is better than showing an amount.
 */
const NUMBER_EN = String.raw`[+\-−]?(?:(?<!\d)\d{1,3}(?:[ \u00a0]\d{3})+(?!\d)|\d(?:[\d.,]*\d)?)(?:[.,][-–]+)?(?:\s?(?:k|m|bn|thousand|million|Tsd\.?|Mio\.?)(?!\p{L}))?`;

/**
 * Amounts („1.234,56 €“, „€ 1.234“) and unit counts („12,5 Stück“, "12.5 units") inside a sentence.
 * Percentages stay readable in privacy mode: they do not tell how much money there is.
 */
const amounts = (number: string, units: string) =>
	String.raw`${number}(?:\s?€|\s${units})|[+\-−]?€\s?${number}`;

/**
 * Names typed by the user („Notgroschen 10.000 Euro“): also with „Euro“ or „EUR“ as a word of its
 * own. Not for every text, because funds are called „S&P 500 EUR Hedged“.
 */
const typedAmounts = (number: string, units: string) =>
	String.raw`${amounts(number, units)}|${number}\s?eur(?:os?)?(?![\p{L}\d-])|(?<!\p{L})EUR\s?${number}`;

const UNITS_DE = 'Stück(?!e)';
const UNITS_EN = String.raw`(?:(?:units?|shares?|coins?)(?!\p{L})|Stück(?!e))`;

const PATTERNS: Record<Language, { sentence: RegExp; typed: RegExp }> = {
	de: {
		sentence: new RegExp(amounts(NUMBER_DE, UNITS_DE), 'gu'),
		typed: new RegExp(typedAmounts(NUMBER_DE, UNITS_DE), 'giu')
	},
	en: {
		sentence: new RegExp(amounts(NUMBER_EN, UNITS_EN), 'gu'),
		typed: new RegExp(typedAmounts(NUMBER_EN, UNITS_EN), 'giu')
	}
};

export interface TextPart {
	text: string;
	/** An amount or a unit count: hidden in privacy mode. */
	amount: boolean;
}

/** Splits a sentence (or a name typed by the user) so that its amounts can be hidden in privacy mode. */
export function amountParts(text: string, typed = false): TextPart[] {
	const patterns = PATTERNS[language()];
	const parts: TextPart[] = [];
	let end = 0;
	for (const match of text.matchAll(typed ? patterns.typed : patterns.sentence)) {
		if (match.index > end) parts.push({ text: text.slice(end, match.index), amount: false });
		parts.push({ text: match[0], amount: true });
		end = match.index + match[0].length;
	}
	if (end < text.length || parts.length === 0) parts.push({ text: text.slice(end), amount: false });
	return parts;
}
