import { describe, expect, it } from 'vitest';
import {
	baselineAt,
	dailyBalances,
	rangeChange,
	rangeStart,
	valueAt
} from '../../../src/lib/domain/networth.ts';
import {
	categoryBreakdown,
	moneyFlow,
	monthSummaries,
	savingsRateBp,
	summarize,
	type CategoryTotal
} from '../../../src/lib/domain/reports.ts';
import { cents, sumCents } from '../../../src/lib/money/index.ts';

const categories = [
	{ id: 'wohnen', parentId: null, name: 'Wohnen', color: '#111111' },
	{ id: 'miete', parentId: 'wohnen', name: 'Miete', color: '#111111' },
	{ id: 'strom', parentId: 'wohnen', name: 'Strom', color: '#111111' },
	{ id: 'essen', parentId: null, name: 'Lebensmittel', color: '#222222' },
	{ id: 'gehalt', parentId: null, name: 'Gehalt', color: '#333333' },
	{ id: 'zinsen', parentId: null, name: 'Zinsen', color: '#444444' }
];

const row = (
	month: string,
	type: 'expense' | 'income',
	categoryId: string | null,
	total: number
): CategoryTotal => ({
	month,
	type,
	categoryId,
	totalCents: cents(total)
});

const november = [
	row('2026-11', 'income', 'gehalt', 300_000),
	row('2026-11', 'income', 'zinsen', 2_000),
	row('2026-11', 'expense', 'miete', -90_000),
	row('2026-11', 'expense', 'strom', -8_000),
	row('2026-11', 'expense', 'essen', -42_000),
	row('2026-11', 'expense', null, -1_000)
];

describe('savingsRateBp', () => {
	it('is the share of income that was not spent', () => {
		// 3.000 € income, 2.250 € spent → 750 € saved → 25 %
		expect(savingsRateBp(cents(300_000), cents(225_000))).toBe(2_500);
		expect(savingsRateBp(cents(300_000), cents(0))).toBe(10_000);
	});

	it('is negative when more was spent than earned', () => {
		// 2.000 € income, 2.500 € spent → −25 %
		expect(savingsRateBp(cents(200_000), cents(250_000))).toBe(-2_500);
	});

	it('is undefined without income', () => {
		expect(savingsRateBp(cents(0), cents(50_000))).toBeNull();
	});
});

describe('monthSummaries', () => {
	it('sums income and expenses per month', () => {
		const result = monthSummaries(
			[...november, row('2026-10', 'expense', 'essen', -30_000)],
			['2026-10', '2026-11', '2026-12']
		);
		expect(result[0]).toEqual({
			month: '2026-10',
			incomeCents: 0,
			expenseCents: 30_000,
			balanceCents: -30_000,
			savingsRateBp: null
		});
		// income 3.020 €, expenses 900 + 80 + 420 + 10 = 1.410 € → balance 1.610 € → 53,31 %
		expect(result[1]).toEqual({
			month: '2026-11',
			incomeCents: 302_000,
			expenseCents: 141_000,
			balanceCents: 161_000,
			savingsRateBp: 5_331
		});
		expect(result[2]).toEqual({
			month: '2026-12',
			incomeCents: 0,
			expenseCents: 0,
			balanceCents: 0,
			savingsRateBp: null
		});
	});

	it('summarizes a whole period', () => {
		expect(summarize(november)).toEqual({
			incomeCents: 302_000,
			expenseCents: 141_000,
			balanceCents: 161_000,
			savingsRateBp: 5_331
		});
	});
});

describe('categoryBreakdown', () => {
	it('rolls sub-categories up into their parent, largest first, with shares', () => {
		const slices = categoryBreakdown(november, categories, 'expense');
		expect(slices.map((s) => [s.name, s.totalCents])).toEqual([
			['Wohnen', 98_000],
			['Lebensmittel', 42_000],
			['Ohne Kategorie', 1_000]
		]);
		// 980 / 1.410 = 69,50 % · 420 / 1.410 = 29,79 % · 10 / 1.410 = 0,71 %
		expect(slices.map((s) => s.shareBp)).toEqual([6_950, 2_979, 71]);
		expect(sumCents(slices.map((s) => s.totalCents))).toBe(141_000);
	});

	it('handles income and leaves out categories that net to zero', () => {
		expect(categoryBreakdown(november, categories, 'income').map((s) => s.name)).toEqual([
			'Gehalt',
			'Zinsen'
		]);
		const refunded = [
			row('2026-11', 'expense', 'essen', 0),
			row('2026-11', 'expense', 'miete', -100)
		];
		expect(categoryBreakdown(refunded, categories, 'expense').map((s) => s.name)).toEqual([
			'Wohnen'
		]);
	});
});

describe('moneyFlow', () => {
	const income = categoryBreakdown(november, categories, 'income');
	const expenses = categoryBreakdown(november, categories, 'expense');

	it('balances: what flows in equals what flows out, the rest is saved', () => {
		const flow = moneyFlow(income, expenses);
		const into = sumCents(
			flow.links.filter((l) => l.target === 'Verfügbar').map((l) => l.valueCents)
		);
		const out = sumCents(
			flow.links.filter((l) => l.source === 'Verfügbar').map((l) => l.valueCents)
		);
		expect(into).toBe(302_000);
		expect(out).toBe(302_000);
		expect(flow.links.find((l) => l.target === 'Gespart')?.valueCents).toBe(161_000);
		expect(new Set(flow.nodes.map((n) => n.name)).size).toBe(flow.nodes.length);
	});

	it('shows the gap coming from savings when more was spent than earned', () => {
		const flow = moneyFlow([{ ...income[1] }], expenses);
		// income 20 €, expenses 1.410 € → 1.390 € from savings
		expect(flow.links.find((l) => l.source === 'Aus Erspartem')?.valueCents).toBe(139_000);
		expect(flow.links.some((l) => l.target === 'Gespart')).toBe(false);
	});

	it('is empty without data', () => {
		expect(moneyFlow([], [])).toEqual({ nodes: [], links: [] });
	});
});

describe('dailyBalances', () => {
	const accounts = [
		{ id: 'giro', openingDate: '2026-11-10', openingBalanceCents: cents(100_000) },
		{ id: 'bar', openingDate: '2026-11-12', openingBalanceCents: cents(5_000) }
	];
	const bookings = [
		{ accountId: 'giro', date: '2026-11-11', amountCents: cents(-4_990) },
		{ accountId: 'giro', date: '2026-11-11', amountCents: cents(-1_000) },
		{ accountId: 'giro', date: '2026-11-13', amountCents: cents(250_000) },
		{ accountId: 'bar', date: '2026-11-13', amountCents: cents(-600) }
	];

	it('gives the end-of-day balance for every day since the account was opened', () => {
		const values = dailyBalances(accounts, bookings, '2026-11-14');
		const giro = values.filter((v) => v.accountId === 'giro').map((v) => [v.date, v.valueCents]);
		expect(giro).toEqual([
			['2026-11-10', 100_000],
			['2026-11-11', 94_010],
			['2026-11-12', 94_010],
			['2026-11-13', 344_010],
			['2026-11-14', 344_010]
		]);
		const cash = values.filter((v) => v.accountId === 'bar').map((v) => v.valueCents);
		expect(cash).toEqual([5_000, 4_400, 4_400]);
	});

	it('starts with the first booking if it is dated before the opening date', () => {
		const values = dailyBalances(
			[accounts[1]],
			[{ accountId: 'bar', date: '2026-11-10', amountCents: cents(-100) }],
			'2026-11-12'
		);
		expect(values.map((v) => v.valueCents)).toEqual([-100, -100, 4_900]);
	});
});

describe('series helpers', () => {
	const series = [
		{ date: '2026-10-31', valueCents: cents(100) },
		{ date: '2026-11-01', valueCents: cents(200) },
		{ date: '2026-11-05', valueCents: cents(300) }
	];

	it('finds the value on a day', () => {
		expect(valueAt(series, '2026-11-03')).toBe(200);
		expect(valueAt(series, '2026-10-31')).toBe(100);
		expect(valueAt(series, '2026-10-30')).toBeNull();
		expect(valueAt(series, '2027-01-01')).toBe(300);
	});

	// Bug: the overview showed "Jahr –" when the records began during the current year.
	it('uses the first recorded value when the records start after the date', () => {
		// series starts 31.10.2026 with 100 €; year start 31.12.2025 is before that
		expect(baselineAt(series, '2025-12-31')).toBe(100);
		// a known day still wins
		expect(baselineAt(series, '2026-11-03')).toBe(200);
		expect(baselineAt([], '2025-12-31')).toBeNull();
	});

	it('changes over a range, checked by hand', () => {
		// 1M on 05.11. starts on 06.10., before the records: compares with the first value,
		// 300 − 100 = 200, and says since when
		expect(rangeChange(series, '1M', '2026-11-05')).toEqual({
			changeCents: 200,
			outsideCents: 0,
			since: '2026-10-31'
		});
		expect(rangeChange(series, 'Max', '2026-11-05')).toEqual({
			changeCents: 200,
			outsideCents: 0,
			since: null
		});

		const years = [
			{ date: '2025-11-05', valueCents: cents(1_000) },
			{ date: '2025-12-31', valueCents: cents(1_500) },
			{ date: '2026-01-01', valueCents: cents(1_400) },
			{ date: '2026-11-05', valueCents: cents(900) }
		];
		// year to date counts from 31 December: 900 − 1500 = −600 (not from 1 January: −500)
		expect(rangeChange(years, 'YTD', '2026-11-05')).toEqual({
			changeCents: -600,
			outsideCents: 0,
			since: null
		});
		// one year: 05.11.2025 → 900 − 1000
		expect(rangeChange(years, '1J', '2026-11-05')).toEqual({
			changeCents: -100,
			outsideCents: 0,
			since: null
		});
	});

	it('what came from outside is part of the value, not of the change', () => {
		const series = [
			{ date: '2026-10-01', valueCents: cents(500) },
			{ date: '2026-11-05', valueCents: cents(1_600) }
		];
		const outside = [
			{ date: '2026-10-01', amountCents: 500 }, // already in the first value
			{ date: '2026-10-20', amountCents: 1_000 },
			{ date: '2026-11-06', amountCents: 7 } // later than today
		];
		expect(rangeChange(series, 'Max', '2026-11-05', outside)).toEqual({
			changeCents: 100,
			outsideCents: 1_000,
			since: null
		});
		// money that went out is no loss
		expect(
			rangeChange(series, 'Max', '2026-11-05', [{ date: '2026-10-20', amountCents: -300 }])
		).toMatchObject({ changeCents: 1_400, outsideCents: -300 });
	});

	it('has no change on the first day', () => {
		expect(rangeChange([], '6M', '2026-11-05')).toBeNull();
		expect(rangeChange(series.slice(0, 1), '6M', '2026-10-31')).toBeNull();
	});

	it('knows where each chart range starts', () => {
		expect(rangeStart('1M', '2026-11-14')).toBe('2026-10-15');
		expect(rangeStart('YTD', '2026-11-14')).toBe('2026-01-01');
		expect(rangeStart('1J', '2026-11-14')).toBe('2025-11-14');
		expect(rangeStart('Max', '2026-11-14')).toBeNull();
	});
});
