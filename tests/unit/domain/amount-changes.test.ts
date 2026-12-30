import { describe, expect, it } from 'vitest';
import {
	amountOn,
	amountPerYear,
	firstDueOnOrAfter,
	nextAmountChange
} from '../../../src/lib/domain/amount-changes.ts';
import { cents } from '../../../src/lib/money/index.ts';

const change = (validFrom: string, amount: number) => ({ validFrom, amountCents: cents(amount) });
/** 13,99 € at first, 15,99 € from February, back down to 9,99 € from June. Deliberately unsorted. */
const netflix = {
	baseCents: cents(1_399),
	changes: [change('2027-06-01', 999), change('2027-02-01', 1_599)]
};

describe('amount on a day', () => {
	it('is the first amount until the day before a change', () => {
		expect(amountOn(netflix, '2020-01-01')).toBe(1_399);
		expect(amountOn(netflix, '2027-01-31')).toBe(1_399);
	});

	it('is the new amount from the day of the change on', () => {
		expect(amountOn(netflix, '2027-02-01')).toBe(1_599);
		expect(amountOn(netflix, '2027-05-31')).toBe(1_599);
	});

	it('follows several changes, also a lower amount', () => {
		expect(amountOn(netflix, '2027-06-01')).toBe(999);
		expect(amountOn(netflix, '2030-01-01')).toBe(999);
	});
});

describe('next change', () => {
	it('is the first one after today', () => {
		expect(nextAmountChange(netflix, '2027-01-31')).toEqual(change('2027-02-01', 1_599));
		// on the day itself the amount already applies
		expect(nextAmountChange(netflix, '2027-02-01')).toEqual(change('2027-06-01', 999));
		expect(nextAmountChange(netflix, '2027-06-01')).toBeNull();
	});

	it('skips an entry that does not change the amount', () => {
		const same = {
			baseCents: cents(500),
			changes: [change('2027-02-01', 500), change('2027-03-01', 600)]
		};
		expect(nextAmountChange(same, '2027-01-01')).toEqual(change('2027-03-01', 600));
	});
});

describe('amount per year', () => {
	const monthly = { interval: 'monthly', dayOfMonth: 1, nextDueDate: '2027-01-01' } as const;

	it('without a planned change is the amount times the number of runs', () => {
		const plain = { baseCents: cents(1_399), changes: [] };
		// 12 × 13,99 = 167,88
		expect(amountPerYear(plain, monthly, '2026-12-24')).toBe(16_788);
		// 52 × 13,99 = 727,48
		expect(amountPerYear(plain, { ...monthly, interval: 'weekly' }, '2026-12-24')).toBe(72_748);
	});

	it('adds up the next twelve months with the amount of each run', () => {
		// January 13,99 + February to May 4 × 15,99 + June to December 7 × 9,99
		// = 13,99 + 63,96 + 69,93 = 147,88
		expect(amountPerYear(netflix, monthly, '2026-12-24')).toBe(14_788);
	});

	it('knows the new price of a yearly payment', () => {
		const insurance = { baseCents: cents(8_990), changes: [change('2027-03-01', 9_900)] };
		const yearly = { interval: 'yearly', dayOfMonth: 15 } as const;
		expect(amountPerYear(insurance, { ...yearly, nextDueDate: '2027-11-15' }, '2026-12-24')).toBe(
			9_900
		);
		// due before the price goes up
		expect(amountPerYear(insurance, { ...yearly, nextDueDate: '2027-02-15' }, '2026-12-24')).toBe(
			8_990
		);
	});

	it('counts from today, not from runs a paused order has missed', () => {
		const paused = { ...monthly, nextDueDate: '2026-03-01' };
		expect(amountPerYear(netflix, paused, '2026-12-24')).toBe(14_788);
	});
});

describe('first run with the new amount', () => {
	it('is the run on the day itself or the next one after it', () => {
		const schedule = { interval: 'monthly', dayOfMonth: 31, nextDueDate: '2027-01-31' } as const;
		expect(firstDueOnOrAfter(schedule, '2027-02-28')).toBe('2027-02-28');
		expect(firstDueOnOrAfter(schedule, '2027-03-01')).toBe('2027-03-31');
		// a date in the past: what comes next
		expect(firstDueOnOrAfter(schedule, '2026-05-01')).toBe('2027-01-31');
	});
});
