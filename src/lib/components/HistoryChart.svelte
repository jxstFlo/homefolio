<script lang="ts" generics="Point extends { date: string }">
	import { t } from '#lib/i18n/reports/index.ts';
	import type { EChartsCoreOption } from 'echarts/core';
	import { HISTORY_RANGES, inRange, type HistoryRange } from '#lib/domain/networth.ts';
	import Chart, { type ChartColors } from './Chart.svelte';
	import Segmented from './ui/Segmented.svelte';

	interface Props {
		/** Daily points, oldest first. */
		points: readonly Point[];
		today: string;
		/** Builds the chart from the points of the chosen range (`heroChart`, `priceChart`). */
		build: (visible: Point[], range: HistoryRange) => (colors: ChartColors) => EChartsCoreOption;
		/** Text alternative for screen readers. */
		label: string;
		range?: HistoryRange;
		height?: string;
	}

	let { points, today, build, label, range = $bindable('6M'), height = '15rem' }: Props = $props();
	const RANGES = HISTORY_RANGES.map((value) => ({ value, label: t.ranges[value] }));
	const chart = $derived(build(inRange(points, range, today), range));
</script>

<!-- The chart below the big number of a page, with its range switch. The line starts at the edge of
     the screen (the page has a padding of 16 px). -->
<div class="-mx-4 mt-3">
	<Chart build={chart} {label} {height} />
</div>
<div class="mt-2 md:max-w-[400px]">
	<Segmented options={RANGES} bind:value={range} label={t.historyPeriod} />
</div>
