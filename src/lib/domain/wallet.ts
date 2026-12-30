// Payments with the phone, as the Shortcuts app of the iPhone reports them. The iPhone appends one
// line per payment to a text file and always sends the whole file:
//
//   2026-12-27T18:32:05+01:00;12,50 €;Visa Debit;Bäckerei Schmidt
//   (time ; amount ; card ; merchant)
//
// Everything here is text from Apple in the language of the iPhone, so it is read with care: what
// is not certain comes back as null and the app asks, instead of booking a wrong amount.
import { isPlausibleDate } from '../dates.ts';
import { MAX_AMOUNT_CENTS, parseCents, type Cents } from '../money/index.ts';

export interface WalletLine {
	/** The line as it came – together with `occurrence` it identifies the payment. */
	raw: string;
	/** 0 for the first line with this text, 1 for the next identical one … */
	occurrence: number;
	/** Local time of the payment: `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM:SS`; null = not readable. */
	paidAt: string | null;
	amountText: string;
	card: string;
	merchant: string;
}

const clean = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);

/** Splits the file into payments. Empty lines are skipped, nothing else is thrown away. */
export function parseWalletLines(text: string): WalletLine[] {
	const seen = new Map<string, number>();
	const lines: WalletLine[] = [];
	for (const line of text.split(/\r\n|\r|\n/)) {
		const raw = line.replace(/^\uFEFF/, '').trim();
		if (!raw) continue;
		const occurrence = seen.get(raw) ?? 0;
		seen.set(raw, occurrence + 1);
		// the merchant comes last: a semicolon in its name does no harm
		const [time = '', amount = '', card = '', ...merchant] = raw.split(';');
		lines.push({
			raw,
			occurrence,
			paidAt: parseWalletTime(time),
			amountText: clean(amount, 40),
			card: clean(card, 80),
			merchant: clean(merchant.join(';'), 120)
		});
	}
	return lines;
}

const MONTHS = ['jan', 'feb', 'mär', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'];
const two = (value: string) => value.padStart(2, '0');

/**
 * Time of a payment as written on the iPhone. Meant is ISO 8601; the German formats are what comes
 * when that choice was missed ("27.12.2026, 18:32", "27. Dez. 2026 um 18:32"). The time stays as
 * it is on the clock of the iPhone, so a payment abroad keeps its day.
 */
export function parseWalletTime(input: string): string | null {
	const text = input.replace(/\s+/g, ' ').trim().toLocaleLowerCase('de');
	let date: string | undefined;
	let rest = '';
	const iso = /^(\d{4}-\d{2}-\d{2})(.*)$/.exec(text);
	const german = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(.*)$/.exec(text);
	const words = /^(\d{1,2})\. ?([a-zä]+)\.? (\d{4})(.*)$/.exec(text);
	if (iso) [, date, rest] = iso;
	else if (german) {
		date = `${german[3]}-${two(german[2])}-${two(german[1])}`;
		rest = german[4];
	} else if (words) {
		const month = MONTHS.indexOf(words[2].slice(0, 3)) + 1;
		if (month > 0) date = `${words[3]}-${two(String(month))}-${two(words[1])}`;
		rest = words[4];
	}
	if (!isPlausibleDate(date)) return null;
	const time = /^\D{0,5}(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(rest);
	if (!time || Number(time[1]) > 23 || Number(time[2]) > 59) return date;
	return `${date}T${two(time[1])}:${time[2]}:${time[3] ?? '00'}`;
}

/** Seconds between two payments, or null when one of them has no time of day. */
export function secondsBetween(a: string, b: string): number | null {
	if (a.length < 19 || b.length < 19) return null;
	return Math.abs(Date.parse(`${a}Z`) - Date.parse(`${b}Z`)) / 1000;
}

export interface WalletAmount {
	/** null = not certain, the app has to ask. */
	cents: Cents | null;
	/** Set when it is not euros, as written ("$", "CHF"). */
	currency: string | null;
}

const UNCLEAR: WalletAmount = { cents: null, currency: null };

/**
 * Amount of a payment: "12,50 €", "€12.50", "12.50 EUR", "1.234,56 €", "€1,234.56". A foreign
 * currency is reported, never converted. Unclear is what could be read in two ways ("1.234":
 * 1,23 or 1234?), refunds and zero.
 */
export function parseWalletAmount(input: string): WalletAmount {
	const text = input.replace(/[\s\u00a0\u202f'’]/g, '').replace(/\u2212/g, '-');
	const number = /\d[\d.,]*/.exec(text)?.[0];
	if (!number) return UNCLEAR;
	const around = text.replace(number, '');
	const currency = around.replace(/[-+]/g, '');
	if (currency && !/^(€|EUR|Euro)$/i.test(currency)) {
		return /\d/.test(currency) ? UNCLEAR : { cents: null, currency: currency.slice(0, 10) };
	}
	if (around.includes('-')) return UNCLEAR;

	// the decimals are the one or two digits after the last separator
	const match = /^(\d+|\d{1,3}(?:([.,])\d{3})+)(?:([.,])(\d{1,2}))?$/.exec(number);
	if (!match) return UNCLEAR;
	const [, whole, grouping, separator, decimals = ''] = match;
	// "1.234" alone could be 1234 € or a rounded 1,23 €
	if (grouping && (!separator || whole.includes(separator))) return UNCLEAR;
	const cents = parseCents(`${whole.replace(/[.,]/g, '')},${decimals.padEnd(2, '0')}`, 'de');
	return cents !== null && cents > 0 && cents <= MAX_AMOUNT_CENTS
		? { cents, currency: null }
		: UNCLEAR;
}

/** Words of a name, for comparing "VISA Musterbank Debit" with the bank "Musterbank". */
export function nameWords(name: string): string[] {
	return name
		.toLocaleLowerCase('de')
		.normalize('NFC')
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);
}

/** Does `text` contain all words of `name` next to each other? ("Rewe Markt 12" – "Rewe Markt") */
export function containsName(text: string, name: string): boolean {
	const words = nameWords(name);
	return words.length > 0 && ` ${nameWords(text).join(' ')} `.includes(` ${words.join(' ')} `);
}

/** Does `text` begin with all words of `name`? ("REWE SAGT DANKE 123" – "Rewe") */
export function startsWithName(text: string, name: string): boolean {
	const words = nameWords(name);
	return (
		words.join('').length >= 3 && `${nameWords(text).join(' ')} `.startsWith(`${words.join(' ')} `)
	);
}
