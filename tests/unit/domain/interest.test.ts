import { describe, expect, it } from 'vitest';
import { addDays } from '../../../src/lib/dates.ts';
import {
	interestDueDate,
	interestForDays,
	nextInterestDue,
	nextRateChange,
	periodStart,
	rateErrors,
	rateOn,
	type RateEntry
} from '../../../src/lib/domain/interest.ts';
import { cents } from '../../../src/lib/money/index.ts';

const normal = (validFrom: string, rateBp: number): RateEntry => ({
	validFrom,
	validUntil: null,
	rateBp
});
const promo = (validFrom: string, validUntil: string, rateBp: number): RateEntry => ({
	validFrom,
	validUntil,
	rateBp
});

/** One entry per day from `from` to `to`; `balances` lists [first day, euros]. */
function days(from: string, to: string, ...balances: [string, number][]) {
	const result = [];
	for (let date = from; date <= to; date = addDays(date, 1)) {
		const euros = balances.filter(([start]) => start <= date).at(-1)?.[1] ?? 0;
		result.push({ date, valueCents: cents(Math.round(euros * 100)) });
	}
	return result;
}

// 10.000 € at 3,65 % earn exactly 1,00 € per day, at 7,30 % 2,00 € per day.
describe('interestForDays', () => {
	it('changes the rate in the middle of the month', () => {
		// December: 1st–14th 14 × 1,00 € + 15th–31st 17 × 2,00 € = 48,00 €
		const result = interestForDays(days('2026-12-01', '2026-12-31', ['2026-12-01', 10_000]), [
			normal('2026-01-01', 365),
			normal('2026-12-15', 730)
		]);
		expect(result).toEqual({
			totalCents: 4_800,
			segments: [
				{ from: '2026-12-01', to: '2026-12-14', days: 14, rateBp: 365, cents: 1_400 },
				{ from: '2026-12-15', to: '2026-12-31', days: 17, rateBp: 730, cents: 3_400 }
			]
		});
	});

	it('combines a rate change with a changing balance', () => {
		// 1st–9th 9 × 1,00 + 10th–14th (20.000 €) 5 × 2,00 + 15th–31st 17 × 4,00 = 87,00 €
		const result = interestForDays(
			days('2026-12-01', '2026-12-31', ['2026-12-01', 10_000], ['2026-12-10', 20_000]),
			[normal('2026-01-01', 365), normal('2026-12-15', 730)]
		);
		expect(result.totalCents).toBe(8_700);
		expect(result.segments.map((s) => s.cents)).toEqual([1_900, 6_800]);
	});

	it('handles several changes in a short month, also down to 0 %', () => {
		// February 2027: 10 × 1,00 + 10 × 2,00 + 8 × 0 = 30,00 €
		const result = interestForDays(days('2027-02-01', '2027-02-28', ['2027-01-01', 10_000]), [
			normal('2027-01-01', 365),
			normal('2027-02-11', 730),
			normal('2027-02-21', 0)
		]);
		expect(result.totalCents).toBe(3_000);
		expect(result.segments.map((s) => [s.days, s.rateBp])).toEqual([
			[10, 365],
			[10, 730],
			[8, 0]
		]);
	});

	it('divides by 366 in a leap year', () => {
		// 10.000 € at 3,66 % = 366 € a year → 1,00 € per day → 29 days in February 2028
		const february = days('2028-02-01', '2028-02-29', ['2028-01-01', 10_000]);
		expect(interestForDays(february, [normal('2028-01-01', 366)]).totalCents).toBe(2_900);
		// a whole leap year pays exactly the yearly rate
		const year = days('2028-01-01', '2028-12-31', ['2028-01-01', 10_000]);
		expect(interestForDays(year, [normal('2028-01-01', 365)]).totalCents).toBe(36_500);
	});

	it('uses the length of each year when a period crosses New Year', () => {
		// 30/31 Dec 2027: 2 × 1,00 € · 1/2 Jan 2028: 2 × 365/366 = 1,9945 € → 3,99 €
		const period = days('2027-12-30', '2028-01-02', ['2027-01-01', 10_000]);
		expect(interestForDays(period, [normal('2027-01-01', 365)]).totalCents).toBe(399);
	});

	it('rounds once at the end; the parts still add up', () => {
		// 1.000 €: 14 days at 2,49 % = 95,507 ct, 17 days at 2,01 % = 93,616 ct.
		// Together 189,123 → 1,89 € (rounding each part would give 1,90 €).
		const result = interestForDays(days('2026-12-01', '2026-12-31', ['2026-12-01', 1_000]), [
			normal('2026-01-01', 249),
			normal('2026-12-15', 201)
		]);
		expect(result.totalCents).toBe(189);
		expect(result.segments.map((s) => s.cents)).toEqual([95, 94]);
	});

	it('pays nothing on debts, before the first rate or without any rate', () => {
		const december = days('2026-12-01', '2026-12-31', ['2026-12-01', 10_000]);
		expect(interestForDays(december, [])).toEqual({ totalCents: 0, segments: [] });
		// first rate from the 30th: 2 days
		expect(interestForDays(december, [normal('2026-12-30', 365)])).toMatchObject({
			totalCents: 200,
			segments: [{ from: '2026-12-30', to: '2026-12-31' }]
		});
		const debt = days('2026-12-01', '2026-12-31', ['2026-12-01', -10_000]);
		expect(interestForDays(debt, [normal('2026-01-01', 365)]).totalCents).toBe(0);
	});

	it('pays the promotional rate until its last day, then the normal one', () => {
		// 1st–10th 10 × 2,00 € + 11th–31st 21 × 1,00 € = 41,00 €
		const result = interestForDays(days('2026-12-01', '2026-12-31', ['2026-12-01', 10_000]), [
			normal('2026-09-01', 365),
			promo('2026-09-01', '2026-12-10', 730)
		]);
		expect(result.totalCents).toBe(4_100);
		expect(result.segments.map((s) => [s.to, s.rateBp])).toEqual([
			['2026-12-10', 730],
			['2026-12-31', 365]
		]);
	});
});

describe('rateOn', () => {
	const rates = [
		normal('2027-02-01', 100),
		promo('2026-12-01', '2027-03-31', 300),
		normal('2026-11-01', 150)
	];

	it('takes the latest normal rate, a promotional rate wins while it lasts', () => {
		expect(rateOn(rates, '2026-10-31')).toBeNull();
		expect(rateOn(rates, '2026-11-30')).toBe(150);
		expect(rateOn(rates, '2026-12-01')).toBe(300);
		expect(rateOn(rates, '2027-03-31')).toBe(300);
		// the normal rate was changed during the promotion and applies afterwards
		expect(rateOn(rates, '2027-04-01')).toBe(100);
	});

	it('finds the next change', () => {
		expect(nextRateChange(rates, '2026-11-15')).toEqual({ date: '2026-12-01', rateBp: 300 });
		// the change of the normal rate on 1 Feb is not visible during the promotion
		expect(nextRateChange(rates, '2026-12-24')).toEqual({ date: '2027-04-01', rateBp: 100 });
		expect(nextRateChange(rates, '2027-04-01')).toBeNull();
		expect(nextRateChange([promo('2026-12-01', '2026-12-31', 300)], '2026-12-24')).toEqual({
			date: '2027-01-01',
			rateBp: 0
		});
	});
});

describe('rateErrors', () => {
	const others = [normal('2026-11-01', 150), promo('2026-12-01', '2027-03-31', 300)];

	it('accepts a new normal rate and a promotion that starts with a normal rate', () => {
		expect(rateErrors(normal('2026-12-15', 100), others)).toEqual({});
		expect(rateErrors(promo('2027-04-01', '2027-06-30', 250), others)).toEqual({});
		expect(rateErrors(promo('2026-11-01', '2026-11-30', 250), others)).toEqual({});
	});

	it('rejects a second rate from the same day, a wrong end and overlapping promotions', () => {
		expect(rateErrors(normal('2026-11-01', 100), others).validFrom).toContain('schon');
		expect(rateErrors(promo('2027-05-10', '2027-05-09', 1), others).validUntil).toContain('Ende');
		expect(rateErrors(promo('2027-03-31', '2027-05-09', 1), others).validFrom).toContain(
			'01.12.2026 bis 31.03.2027'
		);
	});
});

describe('payout periods', () => {
	const savings = { type: 'savings', openingDate: '2020-05-05', maturityDate: null } as const;
	const fixed = (openingDate: string, maturityDate: string | null = null) =>
		({ type: 'fixed_deposit', openingDate, maturityDate }) as const;

	it('Tagesgeld is paid on the first of the following month', () => {
		expect(interestDueDate(savings, '2026-11-14')).toBe('2026-12-01');
		expect(interestDueDate(savings, '2026-12-01')).toBe('2027-01-01');
		expect(periodStart(savings, '2026-12-24')).toBe('2026-12-01');
	});

	it('Festgeld is paid on the anniversary of the opening date', () => {
		expect(interestDueDate(fixed('2026-03-15'), '2026-03-15')).toBe('2027-03-15');
		expect(interestDueDate(fixed('2026-03-15'), '2027-03-15')).toBe('2028-03-15');
		expect(interestDueDate(fixed('2024-02-29'), '2026-11-14')).toBe('2027-02-28');
		expect(periodStart(fixed('2024-03-15'), '2026-12-24')).toBe('2026-03-15');
		expect(periodStart(fixed('2024-03-15'), '2026-03-15')).toBe('2026-03-15');
		expect(periodStart(fixed('2024-03-15'), '2026-03-14')).toBe('2025-03-15');
		// not opened yet
		expect(periodStart(fixed('2027-01-10'), '2026-12-24')).toBe('2027-01-10');
	});

	it('Festgeld with an end date is paid on that day for the last time', () => {
		const deposit = fixed('2026-03-15', '2027-09-15');
		expect(interestDueDate(deposit, '2026-03-15')).toBe('2027-03-15');
		expect(interestDueDate(deposit, '2027-03-15')).toBe('2027-09-15');
		expect(interestDueDate(deposit, '2027-09-15')).toBeNull();
		expect(periodStart(deposit, '2027-09-14')).toBe('2027-03-15');
		expect(periodStart(deposit, '2028-01-01')).toBe('2027-09-15');
		// the end date only matters for Festgeld
		expect(interestDueDate({ ...savings, maturityDate: '2026-11-20' }, '2026-11-14')).toBe(
			'2026-12-01'
		);
	});

	it('the start of a period and its due date fit together', () => {
		for (const day of ['2026-01-31', '2027-02-28', '2028-02-29', '2028-12-31'])
			for (const account of [savings, fixed('2024-02-29'), fixed('2024-02-29', '2029-01-10')]) {
				const start = periodStart(account, day);
				const due = interestDueDate(account, day)!;
				expect(start <= day && day < due).toBe(true);
				expect(periodStart(account, due)).toBe(due);
				expect(interestDueDate(account, start)).toBe(due);
			}
	});

	it('the next payout is the first one with a rate above 0', () => {
		const due = (rates: RateEntry[]) => nextInterestDue(savings, '2026-12-01', rates);
		expect(due([normal('2026-01-01', 200)])).toBe('2027-01-01');
		expect(due([normal('2027-02-10', 200)])).toBe('2027-03-01');
		expect(due([normal('2026-01-01', 200), normal('2026-12-15', 0)])).toBe('2027-01-01');
		expect(due([normal('2026-01-01', 200), normal('2026-12-01', 0)])).toBeNull();
		expect(due([])).toBeNull();
	});
});
