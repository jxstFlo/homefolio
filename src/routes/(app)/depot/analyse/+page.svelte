<script lang="ts">
	import { t as reportsTexts } from '#lib/i18n/reports/index.ts';
	import { t } from '#lib/i18n/portfolio/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import AllocationCard from '#lib/components/AllocationCard.svelte';
	import Chart from '#lib/components/Chart.svelte';
	import Amount from '#lib/components/ui/Amount.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { barChart } from '#lib/charts.ts';
	import { formatPercentBp } from '#lib/money/index.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const PALETTE = [
		'#2f5bea',
		'#0e9384',
		'#ea580c',
		'#9333ea',
		'#ca8a04',
		'#db2777',
		'#0891b2',
		'#64748b'
	];
	const coloured = (slices: { name: string; valueCents: number; shareBp: number }[]) =>
		slices.map((slice, index) => ({
			name: slice.name,
			totalCents: slice.valueCents as never,
			shareBp: slice.shareBp,
			color: PALETTE[index % PALETTE.length]
		}));
	const charts = $derived(
		[
			{ title: t.byKind, slices: coloured(data.allocation.kind) },
			{ title: t.byDepot, slices: coloured(data.allocation.depot) }
		].filter((chart) => chart.slices.length > 0)
	);
	const percent = (bp: number | null) =>
		bp === null ? '–' : formatPercentBp(bp, { signed: true });
	const tone = (bp: number | null) =>
		bp === null ? '' : bp < 0 ? 'text-negative' : 'text-positive';
	const hasDividends = $derived(data.income.months.some((m) => m.totalCents !== 0));
</script>

<Screen
	title={commonTexts.analysis}
	back={{ href: '/depot', label: navigationTexts.portfolio }}
	privacy
	wide
>
	{#if data.performance.positions.length === 0 && data.income.years.length === 0}
		<EmptyState icon="bars" title={t.nothingYet} text={t.nothingYetHint}>
			<Button onclick={() => openSheet('/depot/transaktionen/neu')}>{commonTexts.addTrade}</Button>
		</EmptyState>
	{:else}
		<Segmented
			class="mb-8 md:max-w-[400px]"
			label={commonTexts.period}
			value={data.range}
			options={data.ranges.map((range) => ({
				value: range,
				label: reportsTexts.ranges[range],
				href: `?zeitraum=${range}`
			}))}
		/>

		<div
			class="grid grid-cols-1 items-start gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
		>
			<div class="min-w-0 space-y-10">
				<List header={t.performance} heading="section" footer={t.performanceHint}>
					<ListRow title={t.returnTimeWeighted}>
						{#snippet trailing()}<span
								class={['font-semibold tabular-nums', tone(data.performance.total.ttwrorBp)]}
								data-testid="ttwror">{percent(data.performance.total.ttwrorBp)}</span
							>{/snippet}
					</ListRow>
					<ListRow title={t.internalRate}>
						{#snippet trailing()}<span
								class={['font-semibold tabular-nums', tone(data.performance.total.irrBp)]}
								data-testid="irr">{percent(data.performance.total.irrBp)}</span
							>{/snippet}
					</ListRow>
					<ListRow title={t.gainInPeriod}>
						{#snippet trailing()}<Amount
								cents={data.performance.total.gainCents}
								tone="signed"
								class="font-semibold"
							/>{/snippet}
					</ListRow>
					<ListRow title={t.valueToday}>
						{#snippet trailing()}<Amount
								cents={data.performance.total.endValueCents}
								class="font-semibold"
							/>{/snippet}
					</ListRow>
				</List>

				{#if data.performance.positions.length > 0}
					<List header={t.perSecurity} heading="section" testid="performance-table">
						{#each data.performance.positions as position (position.securityId)}
							<ListRow href={`/depot/wertpapiere/${position.securityId}`} chevron={false}>
								<span class="line-clamp-2 block text-body break-words">{position.name}</span>
								<span class="flex flex-wrap gap-x-3 text-subhead text-muted">
									<span class="tabular-nums"
										>{t.return}
										<span class={tone(position.ttwrorBp)}>{percent(position.ttwrorBp)}</span></span
									>
									<span class="tabular-nums"
										>{t.irr}
										<span class={tone(position.irrBp)}>{percent(position.irrBp)}</span></span
									>
								</span>
								{#snippet trailing()}<Amount
										cents={position.gainCents}
										tone="signed"
										class="font-semibold"
									/>{/snippet}
							</ListRow>
						{/each}
					</List>
				{/if}

				<section aria-labelledby="dividends-heading">
					<h2 id="dividends-heading" class="px-1 pb-2.5 text-title2">{commonTexts.dividends}</h2>
					<div class="rounded-xl bg-surface p-4">
						{#if hasDividends}
							<Chart
								build={barChart(data.income.months, commonTexts.dividends, '#0e9384')}
								label={t.dividends12}
								height="13rem"
							/>
						{:else}
							<p class="text-subhead text-muted">
								{t.noDividends12}
							</p>
						{/if}
					</div>
				</section>

				<List header={t.incomePerYear} heading="section" testid="income-years">
					{#if data.income.years.length === 0}
						<ListRow title={t.noIncome} />
					{/if}
					{#each data.income.years as year (year.year)}
						<ListRow>
							<span class="block text-headline">{year.year}</span>
							<span class="block text-subhead text-muted">
								{commonTexts.dividends}
								<Amount cents={year.dividendsCents} /> · {navigationTexts.taxes}
								<Amount cents={year.taxesCents} />
							</span>
							{#snippet trailing()}
								<span class="text-right">
									<Amount cents={year.realizedCents} tone="signed" class="block font-semibold" />
									<span class="block text-footnote text-muted">{t.realizedSmall}</span>
								</span>
							{/snippet}
						</ListRow>
					{/each}
				</List>
			</div>
			<div class="min-w-0">
				{#if charts.length > 0}
					<section aria-labelledby="allocation-heading" class="space-y-4">
						<h2 id="allocation-heading" class="px-1 text-title2">{t.split}</h2>
						<List label={commonTexts.insights}>
							<ListRow
								href="/depot/durchschau"
								title={commonTexts.insights}
								subtitle={t.insightsHint}
							>
								{#snippet leading()}<Icon name="pie" size={22} class="text-accent" />{/snippet}
							</ListRow>
						</List>
						{#each charts as chart (chart.title)}
							<AllocationCard title={chart.title} slices={chart.slices} />
						{/each}
					</section>
				{/if}
			</div>
		</div>
	{/if}
</Screen>
