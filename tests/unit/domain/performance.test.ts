import { describe, expect, it } from 'vitest';
import {
	allocation,
	irrBp,
	parseWeights,
	periodCashFlows,
	realizedEvents,
	ttwrorBp,
	type DatedTrade,
	type DayPoint
} from '../../../src/lib/domain/performance.ts';
import { cents, fromMicro } from '../../../src/lib/money/index.ts';

describe('irrBp (IZF, money-weighted, per year)', () => {
	it('1.000 € become 1.100 € in exactly one year → 10 %', () => {
		expect(
			irrBp([
				{ date: '2025-01-01', amountCents: -100_000 },
				{ date: '2026-01-01', amountCents: 110_000 }
			])
		).toBe(1_000);
	});

	it('is annualized: +5 % in half a year is about 10,25 % per year', () => {
		// (1,05)^(365/181) − 1 = 10,34 % (181 days from 1 Jan to 1 Jul)
		expect(
			irrBp([
				{ date: '2026-01-01', amountCents: -100_000 },
				{ date: '2026-07-01', amountCents: 105_000 }
			])
		).toBe(1_034);
	});

	it('weights money by how long it was invested', () => {
		// 1.000 € at the start, another 1.000 € after one year, 2.310 € after two years:
		// 1000·(1+r)² + 1000·(1+r) = 2310 → r = 10 %
		expect(
			irrBp([
				{ date: '2024-01-01', amountCents: -100_000 },
				{ date: '2024-12-31', amountCents: -100_000 },
				{ date: '2025-12-31', amountCents: 231_000 }
			])
		).toBe(1_000);
	});

	it('counts dividends received along the way', () => {
		// 1.000 € in, 50 € dividend after a year, 1.050 € value after two years → 5 %
		expect(
			irrBp([
				{ date: '2024-01-01', amountCents: -100_000 },
				{ date: '2024-12-31', amountCents: 5_000 },
				{ date: '2025-12-31', amountCents: 105_000 }
			])
		).toBe(500);
	});

	it('is negative for a loss', () => {
		expect(
			irrBp([
				{ date: '2025-01-01', amountCents: -100_000 },
				{ date: '2026-01-01', amountCents: 80_000 }
			])
		).toBe(-2_000);
	});

	it('cannot be determined without both a payment and a return, or within one day', () => {
		expect(irrBp([{ date: '2026-01-01', amountCents: -100_000 }])).toBeNull();
		expect(irrBp([])).toBeNull();
		expect(
			irrBp([
				{ date: '2026-01-01', amountCents: -100_000 },
				{ date: '2026-01-01', amountCents: 100_500 }
			])
		).toBeNull();
	});
});

describe('ttwrorBp (time-weighted)', () => {
	const day = (date: string, value: number, inflow = 0, outflow = 0): DayPoint => ({
		date,
		valueCents: value,
		inflowCents: inflow,
		outflowCents: outflow
	});

	it('is the simple return without deposits in between', () => {
		// buy for 1.000 €, later worth 1.100 € → +10 %
		expect(ttwrorBp([day('2026-01-02', 100_000, 100_000), day('2026-01-03', 110_000)])).toBe(1_000);
	});

	it('is not distorted by a large deposit after a gain', () => {
		// day 1: 1.000 € in → day 2: +10 % (1.100 €) → day 3: 10.000 € more, market flat (11.100 €)
		// → day 4: −5 % (10.545 €). Time-weighted: 1,10 × 1,00 × 0,95 = 1,045 → +4,5 %
		// (in euros the investor lost: 11.000 € paid in, 10.545 € left)
		const points = [
			day('2026-01-01', 100_000, 100_000),
			day('2026-01-02', 110_000),
			day('2026-01-03', 1_110_000, 1_000_000),
			day('2026-01-04', 1_054_500)
		];
		expect(ttwrorBp(points)).toBe(450);
	});

	it('counts withdrawals and dividends as return of the day', () => {
		// 1.000 € → sells half for 550 € while the rest is worth 550 € → +10 %
		expect(
			ttwrorBp([day('2026-01-01', 100_000, 100_000), day('2026-01-02', 55_000, 0, 55_000)])
		).toBe(1_000);
		// dividend of 20 € on 1.000 €, price unchanged → +2 %
		expect(
			ttwrorBp([day('2026-01-01', 100_000, 100_000), day('2026-01-02', 100_000, 0, 2_000)])
		).toBe(200);
	});

	it('continues from the value at the start of a period', () => {
		// worth 2.000 € before the period, 2.100 € at the end → +5 %
		expect(ttwrorBp([day('2026-02-01', 204_000), day('2026-02-02', 210_000)], 200_000)).toBe(500);
	});

	it('survives a phase without any holdings', () => {
		// +10 %, everything sold, later a new purchase that loses 10 % → 1,1 × 0,9 = 0,99 → −1 %
		const points = [
			day('2026-01-01', 100_000, 100_000),
			day('2026-01-02', 0, 0, 110_000),
			day('2026-01-03', 0),
			day('2026-01-04', 50_000, 50_000),
			day('2026-01-05', 45_000)
		];
		expect(ttwrorBp(points)).toBe(-100);
	});

	it('ignores a leftover below one euro', () => {
		// 100 € → 150 € (+50 %), all but 0,01 € sold; the leftover then "triples"
		const points = [
			day('2026-01-01', 10_000, 10_000),
			day('2026-01-02', 1, 0, 14_999),
			day('2026-01-03', 3),
			day('2026-01-04', 1),
			// a new purchase counts again: +10 %
			day('2026-01-05', 10_001, 10_000),
			day('2026-01-06', 11_001)
		];
		expect(ttwrorBp(points)).toBe(6_500);
		expect(ttwrorBp([day('2026-01-01', 50, 50), day('2026-01-02', 80)])).toBeNull();
	});

	it('is undefined when nothing was ever invested', () => {
		expect(ttwrorBp([day('2026-01-01', 0)])).toBeNull();
		expect(ttwrorBp([])).toBeNull();
	});

	it('builds the cash flows of a period for the IRR', () => {
		const points = [day('2026-01-10', 150_000, 50_000), day('2026-01-20', 160_000, 0, 2_000)];
		expect(periodCashFlows(points, 100_000, '2026-01-01')).toEqual([
			{ date: '2026-01-01', amountCents: -100_000 },
			{ date: '2026-01-10', amountCents: -50_000 },
			{ date: '2026-01-20', amountCents: 2_000 },
			{ date: '2026-01-20', amountCents: 160_000 }
		]);
	});
});

describe('realizedEvents', () => {
	const trade = (
		date: string,
		type: DatedTrade['type'],
		shares: number | null,
		amount: number,
		taxes = 0
	): DatedTrade => ({
		date,
		type,
		quantity: shares === null ? null : fromMicro(shares * 1_000_000),
		amountCents: cents(amount),
		feesCents: cents(0),
		taxesCents: cents(taxes),
		splitRatio: null
	});

	it('lists gains from sales and dividends with their dates', () => {
		const events = realizedEvents([
			trade('2025-03-01', 'buy', 10, 100_000),
			trade('2025-06-15', 'dividend', null, 2_500, 660),
			trade('2025-12-01', 'sell', 4, 48_000, 2_000),
			trade('2026-02-01', 'sell', 6, 54_000)
		]);
		expect(events).toEqual([
			{ date: '2025-06-15', realizedCents: 0, dividendCents: 2_500, taxesCents: 660 },
			// 480 € − 4 × 100 € = 80 €
			{ date: '2025-12-01', realizedCents: 8_000, dividendCents: 0, taxesCents: 2_000 },
			// 540 € − 6 × 100 € = −60 €
			{ date: '2026-02-01', realizedCents: -6_000, dividendCents: 0, taxesCents: 0 }
		]);
	});
});

describe('allocation', () => {
	it('sums by name with shares, largest first', () => {
		expect(
			allocation([
				{ name: 'ETF', valueCents: 600_000 },
				{ name: 'Aktie', valueCents: 250_000 },
				{ name: 'ETF', valueCents: 150_000 },
				{ name: 'Krypto', valueCents: 0 }
			])
		).toEqual([
			{ name: 'ETF', valueCents: 750_000, shareBp: 7_500 },
			{ name: 'Aktie', valueCents: 250_000, shareBp: 2_500 }
		]);
		expect(allocation([])).toEqual([]);
	});
});

describe('parseWeights', () => {
	it('reads names with percentages', () => {
		expect(parseWeights('USA 60, Europa 25,5; Asien 14,5 %')).toEqual({
			weights: [
				{ key: 'USA', weightBp: 6_000 },
				{ key: 'Europa', weightBp: 2_550 },
				{ key: 'Asien', weightBp: 1_450 }
			]
		});
		expect(parseWeights('')).toEqual({ weights: [] });
	});

	it('insists on 100 % and unique names', () => {
		expect(parseWeights('USA 60, Europa 30')).toEqual({
			error: 'Die Anteile müssen zusammen 100 % ergeben.'
		});
		expect(parseWeights('USA 50, usa 50')).toHaveProperty('error');
		expect(parseWeights('USA viel')).toHaveProperty('error');
	});
});
