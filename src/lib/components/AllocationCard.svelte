<script lang="ts">
	import { t } from '#lib/i18n/insights/index.ts';
	import { formatCents, formatPercentBp, type Cents } from '#lib/money/index.ts';
	import Chart from './Chart.svelte';
	import { donutChart } from '#lib/charts.ts';

	interface Slice {
		name: string;
		totalCents: Cents;
		shareBp: number;
		color: string;
	}

	let { title, slices }: { title: string; slices: Slice[] } = $props();
</script>

<section class="rounded-xl bg-surface p-4" aria-label={title}>
	<h3 class="text-headline">{title}</h3>
	<Chart build={donutChart(slices)} label={t.splitBy(title)} height="12rem" />
	<ul class="mt-2">
		{#each slices as slice, index (slice.name)}
			<li class={['flex min-h-tap items-center gap-3', index > 0 && 'hairline-t']}>
				<span class="size-3 shrink-0 rounded-full" style:background-color={slice.color}></span>
				<span class="line-clamp-2 min-w-0 flex-1 text-body break-words">{slice.name}</span>
				<span class="text-subhead text-muted tabular-nums">{formatPercentBp(slice.shareBp)}</span>
				<span class="amount text-right text-body font-semibold"
					>{formatCents(slice.totalCents)}</span
				>
			</li>
		{/each}
	</ul>
</section>
