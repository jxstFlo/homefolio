import { describe, expect, it } from 'vitest';
import { amountRange, dateRange } from '../../../src/lib/domain/booking-filters.ts';

describe('filter of the bookings', () => {
	it('reads amounts in German notation', () => {
		expect(amountRange('10', '1.234,5')).toEqual({ minCents: 1_000, maxCents: 123_450 });
		expect(amountRange(undefined, '50')).toEqual({ maxCents: 5_000 });
	});

	it('turns a range entered the wrong way round', () => {
		expect(amountRange('50', '10')).toEqual({ minCents: 1_000, maxCents: 5_000 });
		expect(dateRange('2026-12-31', '2026-01-01')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
	});

	it('ignores what is not an amount or a date, so no filter is shown for it', () => {
		expect(amountRange('abc', '')).toEqual({});
		expect(dateRange('gestern', '2026-01-01')).toEqual({ to: '2026-01-01' });
	});

	it('compares without sign, like the list does', () => {
		expect(amountRange('-50', '-10')).toEqual({ minCents: 1_000, maxCents: 5_000 });
	});
});
