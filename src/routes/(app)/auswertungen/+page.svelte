<script lang="ts">
	import { t } from '#lib/i18n/reports/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as bookingsTexts } from '#lib/i18n/bookings/index.ts';
	import { goto } from '$app/navigation';
	import Chart from '#lib/components/Chart.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import PeriodNav from '#lib/components/ui/PeriodNav.svelte';
	import Picker from '#lib/components/ui/Picker.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import Sheet from '#lib/components/ui/Sheet.svelte';
	import Tile from '#lib/components/ui/Tile.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { formatDate } from '#lib/dates.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import {
		barChart,
		donutChart,
		incomeExpenseChart,
		sankeyChart,
		savingsRateChart
	} from '#lib/charts.ts';
	import { formatCents, formatPercentBp } from '#lib/money/index.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const hasData = $derived(data.summary.incomeCents !== 0 || data.summary.expenseCents !== 0);
	const hasTrend = $derived(data.months.some((m) => m.incomeCents !== 0 || m.expenseCents !== 0));
	const KINDS = [
		{ value: 'monat', label: t.month },
		{ value: 'jahr', label: t.year },
		{ value: 'frei', label: commonTexts.period }
	];
	let rangeOpen = $state(false);
	const categoryOptions = $derived(data.categories.map((c) => ({ value: c.id, label: c.path })));

	function showTrend(id: string) {
		// a plain value, not reactive state
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const params = new URLSearchParams(data.query);
		if (id) params.set('kategorie', id);
		else params.delete('kategorie');
		void goto(`?${params}`, { reset: false });
	}
</script>

<Screen
	title={navigationTexts.reports}
	back={{ href: '/mehr', label: navigationTexts.more }}
	privacy
	wide
>
	<div class="mb-6 space-y-3">
		<Segmented
			class="md:max-w-[400px]"
			label={commonTexts.period}
			value={data.kind}
			options={KINDS.map((kind) => ({ ...kind, href: `?zeitraum=${kind.value}` }))}
		/>

		{#if data.kind === 'frei'}
			<List>
				<ListRow title={commonTexts.period} onclick={() => (rangeOpen = true)}>
					{#snippet trailing()}<span class="text-muted" data-testid="report-period"
							>{formatDate(data.from)} – {formatDate(data.to)}</span
						>{/snippet}
				</ListRow>
			</List>
		{:else if data.previous && data.next}
			<PeriodNav
				title={data.label}
				label={t.changePeriod}
				testid="report-period"
				previous={{ href: data.previous, label: t.back }}
				next={{ href: data.next, label: commonTexts.next }}
			/>
		{/if}
	</div>

	<section class="mb-10" aria-label={t.summary}>
		<div class="px-1">
			<HeroAmount cents={data.summary.expenseCents} testid="report-expenses" />
			<p class="mt-0.5 text-callout text-muted">{t.spent}</p>
		</div>
		<div class="mt-5 grid grid-cols-2 gap-3 md:max-w-[480px]">
			<Tile title={commonTexts.incomes} amount={data.summary.incomeCents} testid="report-income"
				>{#snippet note()}<span class="text-footnote">{t.received}</span>{/snippet}</Tile
			>
			<Tile title={t.balance} amount={data.summary.balanceCents} testid="report-balance">
				{#snippet note()}
					<span class="text-footnote"
						>{commonTexts.savingsRate}
						<span class="tabular-nums" data-testid="savings-rate"
							>{data.summary.savingsRateBp === null
								? '–'
								: formatPercentBp(data.summary.savingsRateBp)}</span
						></span
					>
				{/snippet}
			</Tile>
		</div>
	</section>

	{#if !hasData && !hasTrend}
		<EmptyState icon="bars" title={t.empty} text={t.emptyHint}>
			<Button onclick={() => openSheet('/buchungen/neu')}>{bookingsTexts.add}</Button>
		</EmptyState>
	{:else}
		<div
			class="grid grid-cols-1 items-start gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
		>
			<div class="min-w-0 space-y-10">
				<section aria-labelledby="donut-heading">
					<h2 id="donut-heading" class="px-1 pb-2.5 text-title2">{t.byCategory}</h2>
					<div class="overflow-hidden rounded-xl bg-surface p-4">
						{#if data.expenses.length === 0}
							<p class="mt-2 text-subhead text-muted">{t.noExpenses}</p>
						{:else}
							<Chart build={donutChart(data.expenses)} label={t.byCategoryRing} height="14rem" />
							<!-- Every category with colour, amount and share; a tap shows its bookings. -->
							<ul
								class="-mx-4 mt-2 -mb-4 [&>li+li_.row-sep]:hairline-t"
								data-testid="category-breakdown"
								aria-label={t.byCategory}
							>
								{#each data.expenses as slice (slice.id ?? 'none')}
									<li>
										<a
											href={slice.id
												? `/buchungen?kategorie=${slice.id}&von=${data.from}&bis=${data.to}`
												: `/buchungen?art=expense&von=${data.from}&bis=${data.to}`}
											class="flex min-h-row items-center gap-3 row-press pl-4"
										>
											<span
												class="size-3 shrink-0 rounded-full"
												style:background-color={slice.color}
												aria-hidden="true"
											></span>
											<span
												class="row-sep flex min-h-row min-w-0 flex-1 items-center gap-3 py-2 pr-4"
											>
												<span class="line-clamp-2 min-w-0 flex-1 text-body break-words"
													>{slice.name}</span
												>
												<span class="flex shrink-0 flex-col items-end">
													<span class="amount text-body font-semibold"
														>{formatCents(slice.totalCents)}</span
													>
													<span class="text-footnote text-muted tabular-nums"
														>{formatPercentBp(slice.shareBp)}</span
													>
												</span>
												<Icon
													name="chevron"
													size={18}
													class="-mr-1 shrink-0 text-muted opacity-60"
												/>
											</span>
										</a>
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				</section>

				<section aria-labelledby="months-heading">
					<h2 id="months-heading" class="px-1 pb-2.5 text-title2">{t.incomeAndExpenses}</h2>
					<div class="overflow-hidden rounded-xl bg-surface p-4">
						<p class="mt-0.5 text-subhead text-muted">{t.last12Months}</p>
						<Chart
							build={incomeExpenseChart(data.months)}
							label={t.incomeAndExpensesMonthly}
							height="15rem"
						/>
					</div>
				</section>
			</div>
			<div class="min-w-0 space-y-10">
				<section aria-labelledby="flow-heading">
					<h2 id="flow-heading" class="px-1 pb-2.5 text-title2">{t.flow}</h2>
					<div class="overflow-hidden rounded-xl bg-surface p-4">
						<p class="mt-0.5 text-subhead text-muted">
							{t.flowHint}
						</p>
						{#if data.flow.links.length === 0}
							<p class="mt-2 text-subhead text-muted">
								{t.noBookings}
							</p>
						{:else}
							<Chart build={sankeyChart(data.flow)} label={t.flowLabel} height="22rem" />
						{/if}
					</div>
				</section>

				<section aria-labelledby="rate-heading">
					<h2 id="rate-heading" class="px-1 pb-2.5 text-title2">{commonTexts.savingsRate}</h2>
					<div class="overflow-hidden rounded-xl bg-surface p-4">
						<p class="mt-0.5 text-subhead text-muted">
							{t.savingsRateHint}
						</p>
						<Chart
							build={savingsRateChart(data.months)}
							label={t.savingsRateMonthly}
							height="15rem"
						/>
					</div>
				</section>

				<section aria-labelledby="trend-heading" class="space-y-3">
					<List header={t.trend} heading="section">
						<Picker
							label={commonTexts.category}
							options={categoryOptions}
							value={data.trendId ?? ''}
							onchange={showTrend}
							testid="trend-category"
						/>
					</List>
					{#if data.categoryTrend}
						<div class="rounded-xl bg-surface p-4">
							<h2 id="trend-heading" class="text-headline">{data.categoryTrend.name}</h2>
							<Chart
								build={barChart(
									data.categoryTrend.months,
									data.categoryTrend.name,
									data.categoryTrend.color
								)}
								label={t.trendOf(data.categoryTrend.name)}
								height="15rem"
							/>
						</div>
					{/if}
				</section>
			</div>
		</div>
	{/if}
</Screen>

{#if rangeOpen}
	<Sheet title={commonTexts.period} onclose={() => (rangeOpen = false)}>
		<form
			id="range-form"
			method="GET"
			onsubmit={(event) => {
				event.preventDefault();
				const form = new FormData(event.currentTarget);
				const query = `zeitraum=frei&von=${form.get('von')}&bis=${form.get('bis')}`;
				rangeOpen = false;
				void goto(`?${query}`);
			}}
		>
			<input type="hidden" name="zeitraum" value="frei" />
			<List>
				<TextField label={commonTexts.from} name="von" type="date" value={data.from} />
				<TextField label={commonTexts.until} name="bis" type="date" value={data.to} />
			</List>
		</form>
		{#snippet footer()}<Button type="submit" form="range-form">{t.show}</Button>{/snippet}
	</Sheet>
{/if}
