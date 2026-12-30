import { readText } from '../limited-response.ts';
import { parseDotDecimal, type FetchFn } from './types.ts';
import { t } from '#lib/i18n/fetchErrors/index.ts';

export const ECB_DAILY_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
/** The last 90 days – loaded once for a currency that has no rates yet (history of prices). */
export const ECB_90_DAYS_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml';

/** All rates since 1999 (several megabytes) – only loaded when older rates are missing. */
export const ECB_ALL_DAYS_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.xml';

export interface EcbRates {
	date: string;
	/** 1 EUR = rate / 1 000 000 units of the currency. */
	rates: { currency: string; rateE6: number }[];
}

/** Parses the daily euro foreign exchange reference rates published by the ECB. */
export function parseEcbRates(xml: string): EcbRates {
	const date = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
	if (!date) throw new Error(t.ratesNoDate);
	const rates: EcbRates['rates'] = [];
	for (const match of xml.matchAll(
		/<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g
	)) {
		const rateE6 = parseDotDecimal(match[2], 6);
		if (rateE6 !== null && rateE6 > 0) rates.push({ currency: match[1], rateE6 });
	}
	if (rates.length === 0) throw new Error(t.ratesEmpty);
	return { date, rates };
}

export async function fetchEcbRates(fetchFn: FetchFn = fetch): Promise<EcbRates> {
	const response = await fetchFn(ECB_DAILY_URL, { signal: AbortSignal.timeout(15_000) });
	if (!response.ok) throw new Error(t.ratesUnreachable(response.status));
	return parseEcbRates(await readText(response));
}

/** Parses the ECB history file: one `<Cube time="…">` block per day. */
export function parseEcbHistory(xml: string): EcbRates[] {
	const days: EcbRates[] = [];
	for (const block of xml.matchAll(
		/<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]\s*>([\s\S]*?)<\/Cube>/g
	)) {
		try {
			days.push(parseEcbRates(`<Cube time="${block[1]}">${block[2]}`));
		} catch {
			// a day without rates is skipped
		}
	}
	if (days.length === 0) throw new Error(t.ratesEmpty);
	return days;
}

export async function fetchEcbHistory(
	fetchFn: FetchFn = fetch,
	url: string = ECB_90_DAYS_URL
): Promise<EcbRates[]> {
	const response = await fetchFn(url, { signal: AbortSignal.timeout(60_000) });
	if (!response.ok) throw new Error(t.ratesUnreachable(response.status));
	return parseEcbHistory(await readText(response));
}
