<script lang="ts" module>
	export interface ChartColors {
		fg: string;
		muted: string;
		border: string;
		bg: string;
		surface: string;
		accent: string;
		positive: string;
		negative: string;
		warning: string;
		/** Privacy mode: the shape and percentages stay, every amount is left out. */
		hideNumbers?: boolean;
	}
</script>

<script lang="ts">
	import type { EChartsCoreOption, EChartsType } from 'echarts/core';
	import { onMount } from 'svelte';
	import { privacy } from '#lib/privacy.svelte.ts';
	import Skeleton from './ui/Skeleton.svelte';

	interface Props {
		/** Builds the chart option; receives the colours of the current theme. */
		build: (colors: ChartColors) => EChartsCoreOption;
		/** Text alternative for screen readers. */
		label: string;
		height?: string;
	}

	let { build, label, height = '18rem' }: Props = $props();
	let element: HTMLDivElement;
	let chart: EChartsType | undefined = $state();
	let drawn = false;
	/** Days or months along the chart; 0 when it has none (ring, flow of money). */
	let steps = 0;

	function colors(): ChartColors {
		const style = getComputedStyle(document.documentElement);
		const read = (name: string) => style.getPropertyValue(name).trim();
		return {
			fg: read('--fg'),
			muted: read('--muted'),
			border: read('--separator'),
			bg: read('--bg'),
			surface: read('--surface'),
			accent: read('--accent'),
			positive: read('--positive'),
			negative: read('--negative'),
			warning: read('--warning'),
			hideNumbers: privacy.on
		};
	}

	function render() {
		if (!chart) return;
		const c = colors();
		// 'inherit' is not valid on a canvas: the browser would fall back to 10 px sans-serif
		const fontFamily = getComputedStyle(element).fontFamily;
		const option = build(c);
		steps = (option.xAxis as { data?: unknown[] } | undefined)?.data?.length ?? 0;
		chart.setOption(
			{
				textStyle: { fontFamily, color: c.fg, fontSize: 13 },
				// the first picture is there at once; later changes (range, theme) move
				animation: drawn,
				animationDuration: 300,
				...option
			},
			true
		);
		drawn = true;
	}

	/** Where the finger went down, and whether it moves along the chart (null: not clear yet). */
	let touch: { x: number; y: number; along: boolean | null } | null = null;

	/** The dot and the hint of the touched day disappear. */
	function letGo() {
		chart?.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
		chart?.dispatchAction({ type: 'hideTip' });
	}

	/** A finger beside the first or last day still means that day, up to this far away. */
	const EDGE_PX = 28;

	/** At the edge ECharts lets go of the day; whoever slides to "today" wants to keep it. */
	function holdAtEdge({ offsetX: x, offsetY: y }: { offsetX: number; offsetY: number }) {
		if (!chart || steps === 0 || chart.containPixel('grid', [x, y])) return;
		const [first, last] = [0, steps - 1].map((step) =>
			Number(chart!.convertToPixel({ xAxisIndex: 0 }, step))
		);
		const nearest = x < first ? first + 0.5 : last - 0.5;
		if ((x >= first && x <= last) || Math.abs(x - nearest) > EDGE_PX) return;
		if (!chart.containPixel('grid', [nearest, y])) return;
		chart.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'mousemove', x: nearest, y });
	}

	/** On the phone they stay after lifting the finger, until the next tap somewhere else … */
	function onTapElsewhere(event: PointerEvent) {
		if (!element.contains(event.target as Node)) letGo();
	}

	function onTouchStart(event: TouchEvent) {
		const { clientX: x, clientY: y } = event.touches[0];
		touch = { x, y, along: null };
	}

	/** A finger that moves along the chart does not scroll the page as well. */
	function onTouchMove(event: TouchEvent) {
		if (!touch) return;
		const { clientX: x, clientY: y } = event.touches[0];
		touch.along ??= Math.abs(x - touch.x) > Math.abs(y - touch.y);
		if (!touch.along) letGo();
		else if (event.cancelable) event.preventDefault();
	}

	function onTouchEnd() {
		if (touch?.along === false) letGo();
	}

	/**
	 * … or until the page is scrolled. When that begins on the chart, ECharts shows the hint again
	 * with every movement, so the touch handlers above take it away each time.
	 */
	function onScroll() {
		if (touch && !touch.along) letGo();
	}

	onMount(() => {
		let disposed = false;
		let observer: ResizeObserver | undefined;
		let themeObserver: MutationObserver | undefined;
		const media = window.matchMedia('(prefers-color-scheme: dark)');
		const onScheme = () => render();
		element.addEventListener('touchstart', onTouchStart, { passive: true });
		// not passive: it may have to keep the page from scrolling
		element.addEventListener('touchmove', onTouchMove, { passive: false });
		element.addEventListener('touchend', onTouchEnd);

		// ECharts is only loaded in the browser and only the chart types the app uses.
		Promise.all([
			import('echarts/core'),
			import('echarts/charts'),
			import('echarts/components'),
			import('echarts/renderers')
		]).then(([core, charts, components, renderers]) => {
			if (disposed) return;
			core.use([
				charts.LineChart,
				charts.BarChart,
				charts.PieChart,
				charts.SankeyChart,
				components.GridComponent,
				components.TooltipComponent,
				components.LegendComponent,
				components.MarkPointComponent,
				renderers.CanvasRenderer
			]);
			chart = core.init(element);
			render();
			// after the first picture: ECharts' own listeners have to come first
			chart.getZr().on('mousemove', holdAtEdge);
			chart.getZr().on('click', holdAtEdge);
			observer = new ResizeObserver(() => chart?.resize());
			observer.observe(element);
			themeObserver = new MutationObserver(() => render());
			themeObserver.observe(document.documentElement, {
				attributeFilter: ['data-theme', 'data-accent']
			});
			media.addEventListener('change', onScheme);
		});

		return () => {
			disposed = true;
			observer?.disconnect();
			themeObserver?.disconnect();
			media.removeEventListener('change', onScheme);
			chart?.dispose();
		};
	});

	// Redraw when the data (the build function) or the privacy mode changes.
	$effect(() => {
		void build;
		void privacy.on;
		render();
	});
</script>

<svelte:window onpointerdowncapture={onTapElsewhere} onscroll={onScroll} />

<div class="relative w-full" style:height>
	{#if !chart}
		<!-- no touches: it disappears, and with it the end of a gesture that started on it -->
		<Skeleton class="pointer-events-none absolute inset-2 h-auto w-auto rounded-md" />
	{/if}
	<div
		bind:this={element}
		role="img"
		aria-label={label}
		style:height
		class="chart w-full"
		data-testid="chart"
		data-ready={chart ? 'true' : 'false'}
	></div>
</div>
