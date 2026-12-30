import { isIsoDate } from '../dates.ts';
import { cents, parseCents, type Cents } from '../money/index.ts';

// Ranges from the filter of the bookings list. What cannot be read is left out, and a range
// entered the wrong way round ("von 50 bis 10") is turned instead of finding nothing.

export function amountRange(
	min: string | undefined,
	max: string | undefined
): { minCents?: Cents; maxCents?: Cents } {
	// the list compares amounts without their sign
	const read = (text: string | undefined) => {
		const value = text ? parseCents(text) : null;
		return value === null ? undefined : cents(Math.abs(value));
	};
	let [low, high] = [read(min), read(max)];
	if (low !== undefined && high !== undefined && low > high) [low, high] = [high, low];
	return {
		...(low === undefined ? {} : { minCents: low }),
		...(high === undefined ? {} : { maxCents: high })
	};
}

export function dateRange(
	from: string | undefined,
	to: string | undefined
): { from?: string; to?: string } {
	let [first, last] = [from, to].map((date) => (isIsoDate(date) ? date : undefined));
	if (first && last && first > last) [first, last] = [last, first];
	return { ...(first ? { from: first } : {}), ...(last ? { to: last } : {}) };
}
