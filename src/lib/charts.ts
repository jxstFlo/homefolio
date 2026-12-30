import type { EChartsCoreOption } from 'echarts/core';
import type { ChartColors } from './components/Chart.svelte';
import { formatDate, formatDayMonth, formatMonthShort } from './dates.ts';
import {
	cents,
	formatCents,
	formatPercentBp,
	formatPrice,
	roundPrice,
	withPercent,
	type Cents
} from './money/index.ts';
import { t } from '#lib/i18n/reports/index.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';

// ECharts gets integer cents; only the labels turn them into text.

/** Whole euros for axis labels: 123456 → "1.235 €". */
export function formatEuroShort(value: number): string {
	return formatCents(cents(Math.round(value / 100) * 100), { whole: true });
}

/** Instead of a number while the amounts are hidden (privacy mode). */
export const HIDDEN = '•••';

const money = (value: unknown) => formatCents(cents(Math.round(Number(value))));

const HTML_ENTITIES: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;'
};

/** Tooltips are HTML: names (categories, holdings of a fund) must stay plain text in them. */
export function escapeHtml(text = ''): string {
	return text.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char]);
}

function axisStyle(c: ChartColors) {
	return {
		axisLine: { lineStyle: { color: c.border } },
		axisTick: { show: false },
		axisLabel: { color: c.muted },
		splitLine: { lineStyle: { color: c.border } }
	};
}

/** The text of a number, or dots while the amounts are hidden. */
function shown<T>(c: ChartColors, format: (value: T) => string): (value: T) => string {
	return c.hideNumbers ? () => HIDDEN : format;
}

function numberAxis(c: ChartColors, format: (value: number) => string, show = true) {
	return {
		type: 'value',
		...axisStyle(c),
		axisLine: { show: false },
		axisLabel: { show, color: c.muted, formatter: format }
	};
}

/** Axis with amounts: without its labels while the amounts are hidden. */
function amountAxis(c: ChartColors) {
	return numberAxis(c, formatEuroShort, !c.hideNumbers);
}

function tooltip(c: ChartColors) {
	return {
		backgroundColor: c.surface,
		borderColor: c.border,
		textStyle: { color: c.fg },
		confine: true
	};
}

/**
 * Where the hint of a touched day or month stands: at the top edge, on the side with more room, so
 * that neither the finger covers the hint nor the hint the dot.
 */
export function besideFinger(
	[x]: readonly number[],
	_params: unknown,
	_element: unknown,
	_box: unknown,
	size: { contentSize: readonly number[]; viewSize: readonly number[] }
): [number, number] {
	const [width] = size.contentSize;
	const [room] = size.viewSize;
	const left = x < room / 2 ? x + HINT_GAP : x - HINT_GAP - width;
	return [Math.max(0, Math.min(left, room - width)), 0];
}
const HINT_GAP = 14;

/** Hint for the day or month under the finger. The finger never covers it, and it keeps up. */
function axisTooltip(c: ChartColors, pointer: 'line' | 'shadow') {
	return {
		...tooltip(c),
		trigger: 'axis',
		position: besideFinger,
		transitionDuration: 0,
		// gone at once when the finger scrolls the page instead
		hideDelay: 0,
		axisPointer:
			pointer === 'line'
				? { type: 'line', z: 1, lineStyle: { color: c.muted, type: 'solid' } } // behind the dot
				: // the touched month as a soft band behind its bars
					{ type: 'shadow', shadowStyle: { color: c.muted, opacity: 0.16 } }
	};
}

/** The dot on a line at the day under the finger: ringed, so it stands out from the line. */
function touchedDot(c: ChartColors, color: string) {
	return {
		scale: false,
		itemStyle: { color, borderColor: c.bg, borderWidth: 3 }
	};
}

/**
 * Labels below a history without a y axis: weeks for about a month, otherwise month names – at
 * most seven, so they never touch on the phone. Longer than two years: the years.
 */
export function historyLabels(dates: readonly string[]): Map<string, string> {
	const labels = new Map<string, string>();
	if (dates.length === 0) return labels;
	if (dates.length <= 45) {
		// every seventh day, counted back from the end; the edges stay free
		for (let i = dates.length - 8; i > 1; i -= 7) labels.set(dates[i], formatDayMonth(dates[i]));
		return labels;
	}
	const starts = dates.filter((date) => date.endsWith('-01'));
	const years = starts.filter((date) => date.endsWith('-01-01'));
	const useYears = starts.length > 24;
	const candidates = useYears ? years : starts;
	const step = Math.ceil(candidates.length / 7);
	candidates
		.filter((_, index) => index % step === 0)
		.forEach((date) =>
			labels.set(
				date,
				useYears ? date.slice(0, 4) : formatMonthShort(date.slice(0, 7)).split(' ')[0]
			)
		);
	return labels;
}

export interface HeroChartOptions {
	name: string;
	/** A second, dashed line for comparison, e.g. the money invested. Same days as the points. */
	compare?: { name: string; values: readonly number[] };
	/** Dots on the line, e.g. purchases (green) and sales (red). */
	markers?: readonly { date: string; label: string; positive: boolean }[];
	/** Text of a value; default: euros from cents. */
	format?: (value: number) => string;
	/**
	 * Says how much the value changed since the first day shown, in percent. Only for prices: in a
	 * balance or a depot, money paid in would look like a gain.
	 */
	change?: boolean;
}

/**
 * The calm chart below a big number: no grid and no y axis, the line runs to the left edge of the
 * screen and ends in a dot (today). On touch a dot follows the finger along the line, with the exact
 * value above it.
 */
export function heroChart(
	points: readonly { date: string; valueCents: number }[],
	{ name, compare, markers = [], format = money, change = false }: HeroChartOptions
) {
	const labels = historyLabels(points.map((p) => p.date));
	const last = points.length - 1;
	const byDate = new Map(points.map((p) => [p.date, p.valueCents]));
	const marked = markers.filter((m) => byDate.has(m.date));
	// on the first days every value is a dot, later only today
	const dots = points.length < 3 ? points : points.slice(last);
	const first = points[0];
	const changeSince = (day: string): string | null => {
		const value = byDate.get(day);
		if (!change || !first || day === first.date || value === undefined || first.valueCents <= 0)
			return null;
		const bp = Math.round((value / first.valueCents - 1) * 10_000);
		return t.changeSince(formatPercentBp(bp, { signed: true }), formatDate(first.date));
	};
	return (c: ChartColors): EChartsCoreOption => ({
		grid: { left: 0, right: 20, top: 14, bottom: 30, containLabel: false },
		tooltip: {
			...axisTooltip(c, 'line'),
			formatter: (params: { name: string; value: number; seriesName: string }[]) => {
				const day = params[0].name;
				const values = params.map((p) => {
					const value = `<strong>${shown(c, format)(p.value)}</strong>`;
					return compare ? `${escapeHtml(p.seriesName)} ${value}` : value;
				});
				const events = marked.filter((m) => m.date === day).map((m) => escapeHtml(m.label));
				return [formatDate(day), ...values, changeSince(day), ...events]
					.filter((line) => line !== null)
					.join('<br>');
			}
		},
		xAxis: {
			type: 'category',
			data: points.map((p) => p.date),
			boundaryGap: false,
			axisLine: { show: false },
			axisTick: { show: false },
			axisLabel: {
				color: c.muted,
				fontSize: 13,
				margin: 12,
				interval: (_: number, value: string) => labels.has(value),
				formatter: (value: string) => labels.get(value) ?? '',
				hideOverlap: true
			}
		},
		yAxis: { type: 'value', scale: true, show: false },
		series: [
			{
				name,
				type: 'line',
				data: points.map((p) => p.valueCents),
				symbol: 'circle',
				symbolSize: 13,
				// only the day under the finger gets one
				showSymbol: false,
				clip: false,
				z: 3,
				lineStyle: { color: c.accent, width: 2.75, cap: 'round', join: 'round' },
				itemStyle: { color: c.accent },
				areaStyle: {
					// below the line also when the value is negative
					origin: 'start',
					color: {
						type: 'linear',
						x: 0,
						y: 0,
						x2: 0,
						y2: 1,
						colorStops: [
							{ offset: 0, color: `${c.accent}70` },
							{ offset: 1, color: `${c.accent}00` }
						]
					}
				},
				emphasis: { ...touchedDot(c, c.accent), lineStyle: { width: 2.75 } },
				markPoint: points.length
					? {
							symbol: 'circle',
							label: { show: false },
							silent: true,
							data: [
								...dots.map((p) => ({
									name: 'dot',
									coord: [p.date, p.valueCents],
									symbolSize: 12,
									itemStyle: { color: c.accent, borderColor: `${c.accent}47`, borderWidth: 6 }
								})),
								...marked.map((m) => ({
									name: m.label,
									coord: [m.date, byDate.get(m.date)],
									symbolSize: 11,
									itemStyle: {
										color: m.positive ? c.positive : c.negative,
										borderColor: c.bg,
										borderWidth: 2
									}
								}))
							]
						}
					: undefined
			},
			...(compare
				? [
						{
							name: compare.name,
							type: 'line',
							data: [...compare.values],
							symbol: 'circle',
							symbolSize: 10,
							showSymbol: false,
							clip: false,
							z: 2,
							lineStyle: { color: c.muted, width: 1.5, type: [3, 4] },
							itemStyle: { color: c.muted },
							emphasis: { ...touchedDot(c, c.muted), lineStyle: { width: 1.5 } }
						}
					]
				: [])
		]
	});
}

export function donutChart(
	slices: readonly { name: string; color: string; totalCents: Cents; shareBp: number }[]
) {
	return (c: ChartColors): EChartsCoreOption => ({
		tooltip: {
			...tooltip(c),
			trigger: 'item',
			formatter: (param: { name: string; value: number; data: { shareBp: number } }) =>
				`${escapeHtml(param.name)}<br><strong>${shown(c, money)(param.value)}</strong> · ${formatPercentBp(param.data.shareBp)}`
		},
		series: [
			{
				type: 'pie',
				radius: ['55%', '85%'],
				avoidLabelOverlap: true,
				label: { show: false },
				itemStyle: { borderColor: c.surface, borderWidth: 2 },
				data: slices.map((slice) => ({
					name: slice.name,
					value: slice.totalCents,
					shareBp: slice.shareBp,
					itemStyle: { color: slice.color }
				}))
			}
		]
	});
}

export function incomeExpenseChart(
	months: readonly { month: string; incomeCents: Cents; expenseCents: Cents }[]
) {
	return (c: ChartColors): EChartsCoreOption => ({
		grid: { left: 8, right: 8, top: 36, bottom: 8, containLabel: true },
		legend: { top: 0, textStyle: { color: c.muted } },
		tooltip: { ...axisTooltip(c, 'shadow'), valueFormatter: shown(c, money) },
		xAxis: {
			type: 'category',
			data: months.map((m) => formatMonthShort(m.month)),
			...axisStyle(c),
			splitLine: { show: false }
		},
		yAxis: amountAxis(c),
		series: [
			{
				name: commonTexts.incomes,
				type: 'bar',
				data: months.map((m) => m.incomeCents),
				itemStyle: { color: c.positive, borderRadius: [4, 4, 0, 0] }
			},
			{
				name: commonTexts.expenses,
				type: 'bar',
				data: months.map((m) => m.expenseCents),
				itemStyle: { color: c.negative, borderRadius: [4, 4, 0, 0] }
			}
		]
	});
}

export function savingsRateChart(
	months: readonly { month: string; savingsRateBp: number | null }[]
) {
	return (c: ChartColors): EChartsCoreOption => ({
		grid: { left: 8, right: 12, top: 16, bottom: 8, containLabel: true },
		tooltip: {
			...axisTooltip(c, 'line'),
			// a percentage: also readable in privacy mode
			valueFormatter: (value: unknown) =>
				value == null ? t.noIncome : formatPercentBp(Math.round(Number(value)))
		},
		xAxis: {
			type: 'category',
			data: months.map((m) => formatMonthShort(m.month)),
			...axisStyle(c),
			splitLine: { show: false }
		},
		yAxis: numberAxis(c, (value) => withPercent(String(Math.round(value / 100)))),
		series: [
			{
				name: commonTexts.savingsRate,
				type: 'line',
				data: months.map((m) => m.savingsRateBp),
				connectNulls: false,
				symbolSize: 7,
				lineStyle: { color: c.accent, width: 2.5 },
				itemStyle: { color: c.accent },
				emphasis: {
					scale: 2,
					itemStyle: { color: c.accent, borderColor: c.surface, borderWidth: 2 },
					lineStyle: { width: 2.5 }
				}
			}
		]
	});
}

export function barChart(
	months: readonly { month: string; totalCents: Cents }[],
	name: string,
	color: string
) {
	return (c: ChartColors): EChartsCoreOption => ({
		grid: { left: 8, right: 8, top: 16, bottom: 8, containLabel: true },
		tooltip: { ...axisTooltip(c, 'shadow'), valueFormatter: shown(c, money) },
		xAxis: {
			type: 'category',
			data: months.map((m) => formatMonthShort(m.month)),
			...axisStyle(c),
			splitLine: { show: false }
		},
		yAxis: amountAxis(c),
		series: [
			{
				name,
				type: 'bar',
				data: months.map((m) => m.totalCents),
				itemStyle: { color, borderRadius: [4, 4, 0, 0] }
			}
		]
	});
}

export function sankeyChart(flow: {
	nodes: readonly { name: string; color: string }[];
	links: readonly { source: string; target: string; valueCents: Cents }[];
}) {
	return (c: ChartColors): EChartsCoreOption => ({
		tooltip: {
			...tooltip(c),
			trigger: 'item',
			formatter: (param: {
				dataType: string;
				name: string;
				value: number;
				data: { source?: string; target?: string };
			}) =>
				param.dataType === 'edge'
					? `${escapeHtml(param.data.source?.replace(t.incomeSuffix, ''))} → ${escapeHtml(param.data.target)}<br><strong>${shown(c, money)(param.value)}</strong>`
					: `${escapeHtml(param.name.replace(t.incomeSuffix, ''))}<br><strong>${shown(c, money)(param.value)}</strong>`
		},
		series: [
			{
				type: 'sankey',
				left: 8,
				right: 110,
				top: 8,
				bottom: 8,
				nodeGap: 12,
				nodeWidth: 14,
				draggable: false,
				emphasis: { focus: 'adjacency' },
				label: {
					color: c.fg,
					formatter: (param: { name: string }) => param.name.replace(t.incomeSuffix, '')
				},
				lineStyle: { color: 'gradient', opacity: 0.35 },
				data: flow.nodes.map((node) => ({ name: node.name, itemStyle: { color: node.color } })),
				links: flow.links.map((link) => ({
					source: link.source,
					target: link.target,
					value: link.valueCents
				}))
			}
		]
	});
}

/**
 * Price history of a security (values in 10^-12 of its currency) with a dot for every purchase
 * and sale. A trade on a day without a price sits on the last price before it (or the first one).
 */
export function priceChart(
	points: readonly { date: string; valueCents: number }[],
	currency: string,
	markers: readonly { date: string; label: string; positive: boolean }[]
) {
	const symbol = currency === 'EUR' ? '€' : currency;
	return heroChart(points, {
		name: commonTexts.price,
		change: true,
		format: (value) => formatPrice(roundPrice(BigInt(Math.round(value))), symbol),
		markers: markers.map((marker) => ({
			...marker,
			date: (points.findLast((p) => p.date <= marker.date) ?? points[0])?.date ?? marker.date
		}))
	});
}
