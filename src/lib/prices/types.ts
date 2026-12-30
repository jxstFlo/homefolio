import type { Price } from '../money/index.ts';

export interface DailyClose {
	date: string;
	close: Price;
}

export interface SecuritySearchResult {
	symbol: string;
	name: string;
	exchange: string | null;
}

export type FetchFn = typeof fetch;

/**
 * Source of public market prices. The app only ever asks for prices of securities by
 * their ticker – no account or personal data leaves the server.
 */
export interface PriceAdapter {
	getDailyCloses(
		symbol: string,
		from: string,
		to: string
	): Promise<{ currency: string | null; closes: DailyClose[] }>;
	search(query: string): Promise<SecuritySearchResult[]>;
}

/**
 * Parses a decimal with a dot ("123.4567") from an external source into a scaled integer,
 * digit by digit. Returns null for anything that is not a plain positive number.
 */
export function parseDotDecimal(text: string, scale: number): number | null {
	const match = /^(\d+)(?:\.(\d+))?$/.exec(text.trim());
	if (!match) return null;
	const fraction = (match[2] ?? '').padEnd(scale + 1, '0');
	const scaled = BigInt(match[1] + fraction.slice(0, scale)) + (fraction[scale] >= '5' ? 1n : 0n);
	const result = Number(scaled);
	return Number.isSafeInteger(result) ? result : null;
}
