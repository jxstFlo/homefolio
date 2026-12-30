import { describe, expect, it } from 'vitest';
import type { ChartColors } from '../../src/lib/components/Chart.svelte';
import {
	besideFinger,
	barChart,
	donutChart,
	heroChart,
	HIDDEN,
	historyLabels,
	incomeExpenseChart,
	priceChart,
	sankeyChart,
	savingsRateChart
} from '../../src/lib/charts.ts';
import { addDays } from '../../src/lib/dates.ts';
import { cents, formatPercentBp } from '../../src/lib/money/index.ts';

const days = (from: string, count: number) =>
	Array.from({ length: count }, (_, index) => addDays(from, index));

describe('labels below the history', () => {
	it('about a month: every seventh day, counted back from today', () => {
		// 23.11. – 23.12.2026
		expect([...historyLabels(days('2026-11-23', 31)).values()]).toEqual([
			'16.12.',
			'09.12.',
			'02.12.',
			'25.11.'
		]);
	});

	it('half a year: the first of every month', () => {
		const labels = historyLabels(days('2026-06-24', 183));
		expect([...labels.values()]).toEqual(['Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']);
		expect(labels.get('2026-07-01')).toBe('Jul');
	});

	it('longer ranges never get more than seven labels', () => {
		for (const count of [1, 2, 45, 46, 200, 366, 700, 1_500, 5_000, 9_000])
			expect(historyLabels(days('2010-01-15', count)).size, `${count} days`).toBeLessThanOrEqual(7);
		// more than two years: years instead of months
		expect([...historyLabels(days('2023-06-01', 1_300)).values()]).toEqual([
			'2024',
			'2025',
			'2026'
		]);
	});

	it('is empty without data', () => {
		expect(historyLabels([]).size).toBe(0);
	});
});

describe('lines and dots', () => {
	const colors = { positive: 'green', negative: 'red', accent: '#0000ff' } as ChartColors;
	interface Series {
		name: string;
		data: unknown[];
		markPoint?: { data: { coord: [string, number]; itemStyle: { color: string } }[] };
	}
	const points = [
		{ date: '2026-12-01', valueCents: 1_000_000 },
		{ date: '2026-12-04', valueCents: 1_100_000 },
		{ date: '2026-12-07', valueCents: 1_050_000 }
	];

	it('a comparison becomes a second line', () => {
		const option = heroChart(points, {
			name: 'Wert',
			compare: { name: 'Investiert', values: [1, 2, 3] }
		})(colors);
		const series = option.series as Series[];
		expect(series.map((s) => s.name)).toEqual(['Wert', 'Investiert']);
		expect(series[1].data).toEqual([1, 2, 3]);
	});

	it('trades sit on the last price before them, or on the first price', () => {
		const option = priceChart(points, 'EUR', [
			{ date: '2026-11-20', label: 'Kauf', positive: true },
			{ date: '2026-12-05', label: 'Verkauf', positive: false }
		])(colors);
		const marks = (option.series as Series[])[0].markPoint!.data.slice(1); // the first one is today
		expect(marks.map((m) => [...m.coord, m.itemStyle.color])).toEqual([
			['2026-12-01', 1_000_000, 'green'],
			['2026-12-04', 1_100_000, 'red']
		]);
	});

	it('today is a dot; on the first two days every value is one', () => {
		const dots = (count: number) =>
			(
				heroChart(points.slice(0, count), { name: 'Wert' })(colors).series as Series[]
			)[0].markPoint!.data.map((dot) => dot.coord[0]);
		expect(dots(3)).toEqual(['2026-12-07']);
		expect(dots(2)).toEqual(['2026-12-01', '2026-12-04']);
	});

	it('a dot follows the finger: no line hides it, only the touched day shows one', () => {
		const option = heroChart(points, {
			name: 'Wert',
			compare: { name: 'Investiert', values: [1, 2, 3] }
		})(colors);
		for (const series of option.series as Record<string, unknown>[]) {
			expect(series).toMatchObject({ symbol: 'circle', showSymbol: false });
			expect(series.emphasis).not.toHaveProperty('disabled');
		}
	});

	it('a price says how much it changed since the first day shown, a balance does not', () => {
		type Tooltip = { formatter: (params: unknown) => string };
		const text = (option: Record<string, unknown>, name: string) =>
			(option.tooltip as Tooltip).formatter([{ name, value: 1, seriesName: '' }]);
		const price = priceChart(points, 'EUR', [])(colors);
		// 1.100.000 / 1.000.000 = +10 %
		expect(text(price, '2026-12-04')).toMatch(/\+10,00\s% seit 01\.12\.2026$/);
		expect(text(price, '2026-12-01')).not.toContain('%');
		expect(text(heroChart(points, { name: 'Depot' })(colors), '2026-12-04')).not.toContain('%');
	});

	it('the hint stays beside the touched day and inside the chart', () => {
		const at = (x: number, width = 100) =>
			besideFinger([x, 100], null, null, null, { contentSize: [width, 40], viewSize: [390, 240] });
		expect(at(100)).toEqual([114, 0]); // room on the right
		expect(at(300)).toEqual([186, 0]); // 300 − 14 − 100
		expect(at(190, 250)).toEqual([140, 0]); // too wide: 390 − 250
		expect(at(200, 250)).toEqual([0, 0]);
	});

	it('works without any price', () => {
		const option = priceChart([], 'EUR', [{ date: '2026-12-05', label: 'Kauf', positive: true }])(
			colors
		);
		expect((option.series as Series[])[0].markPoint).toBeUndefined();
	});
});

describe('privacy mode: the chart stays, its numbers do not', () => {
	const colors = { accent: '#0a84ff', hideNumbers: true } as ChartColors;
	type Formatter = (params: unknown) => string;
	const months = [{ month: '2026-11', incomeCents: cents(250_000), expenseCents: cents(123_456) }];

	it('the line keeps its shape, touching it shows only the day', () => {
		const points = days('2026-11-01', 3).map((date, i) => ({ date, valueCents: 100_000 + i }));
		const option = heroChart(points, { name: 'Vermögen' })(colors) as {
			series: { data: unknown[] }[];
			tooltip: { formatter: Formatter };
		};
		expect(option.series[0].data).toHaveLength(3);
		const text = option.tooltip.formatter([
			{ name: '2026-11-02', value: 100_001, seriesName: 'Vermögen' }
		]);
		expect(text).toBe(`02.11.2026<br><strong>${HIDDEN}</strong>`);
	});

	it('the savings rate is a percentage: it stays readable', () => {
		const option = savingsRateChart([{ month: '2026-11', savingsRateBp: 5_062 }])(colors) as {
			yAxis: { axisLabel: { show: boolean } };
			tooltip: { valueFormatter: Formatter };
		};
		expect(option.yAxis.axisLabel.show).toBe(true);
		expect(option.tooltip.valueFormatter(5_062)).toMatch(/50,62\s%/);
	});

	it('bars: no labels at the axis, dots in the hint', () => {
		for (const build of [
			incomeExpenseChart(months),
			barChart([{ month: '2026-11', totalCents: cents(9_900) }], 'Dividenden', '#0e9384')
		]) {
			const option = build(colors) as {
				yAxis: { axisLabel: { show: boolean } };
				tooltip: { valueFormatter: Formatter };
			};
			expect(option.yAxis.axisLabel.show).toBe(false);
			expect(option.tooltip.valueFormatter(5_062)).toBe(HIDDEN);
			// and with visible numbers as before
			const open = build({ ...colors, hideNumbers: false }) as typeof option;
			expect(open.yAxis.axisLabel.show).toBe(true);
			expect(open.tooltip.valueFormatter(5_062)).toMatch(/50,62/);
		}
	});

	it('ring shows the share, money flow names the category only', () => {
		const slice = { name: 'Miete', color: '#fff', totalCents: cents(80_000), shareBp: 6_400 };
		const ring = donutChart([slice])(colors) as { tooltip: { formatter: Formatter } };
		expect(ring.tooltip.formatter({ name: 'Miete', value: 80_000, data: { shareBp: 6_400 } })).toBe(
			`Miete<br><strong>${HIDDEN}</strong> · ${formatPercentBp(6_400)}`
		);
		const flow = sankeyChart({ nodes: [], links: [] })(colors) as {
			tooltip: { formatter: Formatter };
		};
		expect(
			flow.tooltip.formatter({ dataType: 'node', name: 'Miete', value: 80_000, data: {} })
		).toBe(`Miete<br><strong>${HIDDEN}</strong>`);
	});
});
