import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatDateWeekday, toIsoDate } from '../../src/lib/dates.ts';

describe('dates', () => {
	it('formats ISO dates the German way', () => {
		expect(formatDate('2026-11-14')).toBe('14.11.2026');
		expect(formatDate('2026-01-05T10:00:00.000Z')).toBe('05.01.2026');
		expect(() => formatDate('14.11.2026')).toThrow(RangeError);
	});

	it('uses the German calendar day, not UTC', () => {
		// 23:30 UTC on 14 Nov is already 00:30 on 15 Nov in Germany (winter time, UTC+1)
		expect(toIsoDate(new Date('2026-11-14T23:30:00Z'))).toBe('2026-11-15');
		// summer time (UTC+2): 21:59 UTC is 23:59 in Germany
		expect(toIsoDate(new Date('2026-07-01T21:59:00Z'))).toBe('2026-07-01');
		expect(toIsoDate(new Date('2026-07-01T22:00:00Z'))).toBe('2026-07-02');
	});

	it('formats timestamps in German time', () => {
		expect(formatDateTime('2026-11-14T02:00:00.000Z')).toBe('14.11.2026, 03:00');
		expect(formatDateTime('2026-07-01T01:00:00.000Z')).toBe('01.07.2026, 03:00');
	});
});

describe('formatDateWeekday', () => {
	it('shows the short weekday and the date without leading zeros', () => {
		expect(formatDateWeekday('2026-12-02')).toBe('Mi. 2.12.2026');
		expect(formatDateWeekday('2026-11-14')).toBe('Sa. 14.11.2026');
		expect(formatDateWeekday('2027-01-03')).toBe('So. 3.1.2027');
	});

	it('short year: nothing for this year, two digits for others', () => {
		const options = { shortYear: true, today: '2026-12-24' };
		expect(formatDateWeekday('2026-12-02', options)).toBe('Mi. 2.12.');
		expect(formatDateWeekday('2027-01-03', options)).toBe('So. 3.1.27');
	});
});
