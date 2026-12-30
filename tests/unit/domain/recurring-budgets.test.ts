import { describe, expect, it } from 'vitest';
import {
	budgetLevel,
	budgetMonth,
	budgetProgress,
	budgetUsedBp
} from '../../../src/lib/domain/budgets.ts';
import {
	dueDates,
	firstDueDate,
	monthlyAmount,
	nextOccurrence,
	yearlyAmount
} from '../../../src/lib/domain/recurring.ts';
import { cents, type Cents } from '../../../src/lib/money/index.ts';
import {
	addDays,
	addMonths,
	diffDays,
	isIsoDate,
	lastDayOfMonth,
	monthRange,
	formatMonth,
	formatDayHeading
} from '../../../src/lib/dates.ts';

describe('calendar helpers', () => {
	it('adds days across months and years', () => {
		expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
		expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
		expect(diffDays('2026-11-14', '2026-12-01')).toBe(17);
	});

	it('adds months and clamps to the end of shorter months', () => {
		expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
		expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
		expect(addMonths('2026-02-28', 1, 31)).toBe('2026-03-31');
		expect(addMonths('2026-11-15', 2)).toBe('2027-01-15');
		expect(addMonths('2026-03-15', -3)).toBe('2025-12-15');
	});

	it('validates and formats', () => {
		expect(isIsoDate('2026-02-29')).toBe(false);
		expect(isIsoDate('2028-02-29')).toBe(true);
		expect(isIsoDate('14.11.2026')).toBe(false);
		expect(lastDayOfMonth('2026-02')).toBe('2026-02-28');
		expect(monthRange('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
		expect(formatMonth('2026-03')).toBe('März 2026');
		expect(formatDayHeading('2026-11-14', '2026-11-14')).toBe('Heute');
		expect(formatDayHeading('2026-11-13', '2026-11-14')).toBe('Gestern');
		expect(formatDayHeading('2026-11-09', '2026-11-14')).toBe('Montag, 09.11.2026');
	});
});

describe('recurring schedule', () => {
	it('steps weekly, monthly, quarterly and yearly', () => {
		expect(nextOccurrence('weekly', '2026-11-14', null)).toBe('2026-11-21');
		expect(nextOccurrence('monthly', '2026-11-01', 1)).toBe('2026-12-01');
		expect(nextOccurrence('quarterly', '2026-11-15', 15)).toBe('2027-02-15');
		expect(nextOccurrence('yearly', '2026-11-15', 15)).toBe('2027-11-15');
	});

	it('is month-end safe: the 31st becomes the last day and returns to the 31st', () => {
		expect(nextOccurrence('monthly', '2026-01-31', 31)).toBe('2026-02-28');
		expect(nextOccurrence('monthly', '2026-02-28', 31)).toBe('2026-03-31');
		expect(nextOccurrence('monthly', '2026-03-31', 31)).toBe('2026-04-30');
	});

	it('finds the first due date', () => {
		// start 14.11., day 1 → the 1st has passed → 01.12.
		expect(firstDueDate('monthly', '2026-11-14', 1)).toBe('2026-12-01');
		// start 14.11., day 28 → 28.11.
		expect(firstDueDate('monthly', '2026-11-14', 28)).toBe('2026-11-28');
		expect(firstDueDate('monthly', '2026-11-14', 14)).toBe('2026-11-14');
		expect(firstDueDate('monthly', '2026-02-10', 31)).toBe('2026-02-28');
		expect(firstDueDate('weekly', '2026-11-14', null)).toBe('2026-11-14');
	});

	it('returns nothing before the due date', () => {
		const result = dueDates(
			{ interval: 'monthly', dayOfMonth: 1, nextDueDate: '2026-12-01', endDate: null },
			'2026-11-30'
		);
		expect(result).toEqual({ dates: [], nextDueDate: '2026-12-01', finished: false });
	});

	it('is due on the day itself', () => {
		const result = dueDates(
			{ interval: 'monthly', dayOfMonth: 1, nextDueDate: '2026-12-01', endDate: null },
			'2026-12-01'
		);
		expect(result.dates).toEqual(['2026-12-01']);
		expect(result.nextDueDate).toBe('2027-01-01');
	});

	it('catches up on every run that was missed while the server was off', () => {
		const result = dueDates(
			{ interval: 'monthly', dayOfMonth: 31, nextDueDate: '2026-01-31', endDate: null },
			'2026-04-15'
		);
		expect(result.dates).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
		expect(result.nextDueDate).toBe('2026-04-30');
	});

	it('stops at the end date', () => {
		const result = dueDates(
			{ interval: 'weekly', dayOfMonth: null, nextDueDate: '2026-11-01', endDate: '2026-11-15' },
			'2026-12-31'
		);
		expect(result.dates).toEqual(['2026-11-01', '2026-11-08', '2026-11-15']);
		expect(result.finished).toBe(true);
	});

	it('calculates fixed costs per year and month', () => {
		// 12,99 € monthly → 155,88 € per year
		expect(yearlyAmount(cents(1_299), 'monthly')).toBe(15_588);
		// 10,00 € weekly → 520,00 € per year → 43,33 € per month
		expect(yearlyAmount(cents(1_000), 'weekly')).toBe(52_000);
		expect(monthlyAmount(cents(1_000), 'weekly')).toBe(4_333);
		// 90,00 € quarterly → 30,00 € per month
		expect(monthlyAmount(cents(9_000), 'quarterly')).toBe(3_000);
		// 119,00 € yearly → 9,92 € per month (9,9166…)
		expect(monthlyAmount(cents(11_900), 'yearly')).toBe(992);
	});
});

describe('budgets', () => {
	const flat = (amount: number) => () => cents(amount);
	const spent =
		(byMonth: Record<string, number>) =>
		(month: string): Cents =>
			cents(byMonth[month] ?? 0);

	it('colours by usage: green below 80 %, yellow from 80 %, red from 100 %', () => {
		expect(budgetLevel(cents(7_999), cents(10_000))).toBe('ok');
		expect(budgetLevel(cents(8_000), cents(10_000))).toBe('warn');
		expect(budgetLevel(cents(9_999), cents(10_000))).toBe('warn');
		expect(budgetLevel(cents(10_000), cents(10_000))).toBe('over');
		expect(budgetLevel(cents(1), cents(0))).toBe('over');
		expect(budgetLevel(cents(0), cents(0))).toBe('ok');
	});

	it('does not round: 499,98 € of 500 € are 99,996 % and not used up', () => {
		expect(budgetLevel(cents(49_998), cents(50_000))).toBe('warn');
		expect(budgetUsedBp(cents(49_998), cents(50_000))).toBe(9_999);
		expect(budgetLevel(cents(50_000), cents(50_000))).toBe('over');
		expect(budgetUsedBp(cents(50_000), cents(50_000))).toBe(10_000);
		// 399,99 € of 500 € are 79,998 %
		expect(budgetLevel(cents(39_999), cents(50_000))).toBe('ok');
		expect(budgetUsedBp(cents(39_999), cents(50_000))).toBe(7_999);
		// large amounts stay exact, refunds may exceed the spending
		expect(budgetLevel(cents(99_999_999_999), cents(100_000_000_000))).toBe('warn');
		expect(budgetUsedBp(cents(-1_000), cents(50_000))).toBe(-200);
		expect(budgetUsedBp(cents(1), cents(0))).toBeNull();
	});

	it('the rest per day never adds up to more than is left', () => {
		// 20 € for 3 days: 6,66 € a day (6,67 € would be 20,01 €)
		const month = {
			budgetCents: cents(2_000),
			carryCents: cents(0),
			availableCents: cents(2_000),
			spentCents: cents(0),
			remainingCents: cents(2_000)
		};
		expect(budgetProgress(month, '2026-11', '2026-11-28').perDayCents).toBe(666);
	});

	it('without carry-over every month stands alone', () => {
		const month = budgetMonth({
			startMonth: '2026-09',
			month: '2026-11',
			rollover: false,
			amountFor: flat(40_000),
			spentFor: spent({ '2026-09': 10_000, '2026-11': 25_000 })
		});
		expect(month).toEqual({
			budgetCents: 40_000,
			carryCents: 0,
			availableCents: 40_000,
			spentCents: 25_000,
			remainingCents: 15_000
		});
	});

	it('carries the unspent rest into the next months', () => {
		// Sep: 400 − 300 = 100 rest · Oct: 400 + 100 − 450 = 50 rest · Nov: 400 + 50 available
		const month = budgetMonth({
			startMonth: '2026-09',
			month: '2026-11',
			rollover: true,
			amountFor: flat(40_000),
			spentFor: spent({ '2026-09': 30_000, '2026-10': 45_000, '2026-11': 12_000 })
		});
		expect(month.carryCents).toBe(5_000);
		expect(month.availableCents).toBe(45_000);
		expect(month.remainingCents).toBe(33_000);
	});

	it('does not carry overspending', () => {
		// Oct: 400 − 520 = −120 → nothing carried
		const month = budgetMonth({
			startMonth: '2026-10',
			month: '2026-11',
			rollover: true,
			amountFor: flat(40_000),
			spentFor: spent({ '2026-10': 52_000 })
		});
		expect(month.carryCents).toBe(0);
		expect(month.availableCents).toBe(40_000);
	});

	it('uses the override of a single month', () => {
		const month = budgetMonth({
			startMonth: '2026-10',
			month: '2026-12',
			rollover: true,
			amountFor: (m) => cents(m === '2026-12' ? 60_000 : 40_000),
			spentFor: spent({ '2026-10': 40_000, '2026-11': 35_000 })
		});
		// Nov rest 50 → Dec: 600 + 50
		expect(month.budgetCents).toBe(60_000);
		expect(month.availableCents).toBe(65_000);
	});

	it('shows the rest per day until the end of the month', () => {
		const month = budgetMonth({
			startMonth: '2026-11',
			month: '2026-11',
			rollover: false,
			amountFor: flat(40_000),
			spentFor: spent({ '2026-11': 23_000 })
		});
		// 14.11.: 17 days left including today (14th–30th) → 170,00 € / 17 = 10,00 € per day
		expect(budgetProgress(month, '2026-11', '2026-11-14')).toEqual({
			level: 'ok',
			usedBp: 5_750,
			perDayCents: 1_000,
			daysLeft: 17
		});
		// past month: no daily rest
		expect(budgetProgress(month, '2026-11', '2026-12-03').perDayCents).toBeNull();
		// future month: the whole month is left
		expect(budgetProgress(month, '2026-11', '2026-10-20').daysLeft).toBe(30);
	});

	it('shows zero per day when the budget is used up', () => {
		const month = budgetMonth({
			startMonth: '2026-11',
			month: '2026-11',
			rollover: false,
			amountFor: flat(40_000),
			spentFor: spent({ '2026-11': 41_000 })
		});
		const progress = budgetProgress(month, '2026-11', '2026-11-14');
		expect(progress.level).toBe('over');
		expect(progress.usedBp).toBe(10_250);
		expect(progress.perDayCents).toBe(0);
	});
});
