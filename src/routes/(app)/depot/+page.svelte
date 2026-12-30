<script lang="ts">
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t } from '#lib/i18n/portfolio/index.ts';
	import ChartKey from '#lib/components/ChartKey.svelte';
	import HistoryChart from '#lib/components/HistoryChart.svelte';
	import Amount from '#lib/components/ui/Amount.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Tile from '#lib/components/ui/Tile.svelte';
	import { heroChart } from '#lib/charts.ts';
	import { formatCents, formatPercentBp } from '#lib/money/index.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const ready = $derived(data.hasDepots && data.hasSecurities);
</script>

<Screen
	title={navigationTexts.portfolio}
	hero={ready ? navigationTexts.portfolio : undefined}
	wide={ready}
	back={data.from
		? { href: `/konten/${data.from.id}`, label: data.from.name }
		: { href: '/mehr', label: navigationTexts.more }}
	privacy
	refresh
	add={ready
		? { label: commonTexts.addTrade, onclick: () => openSheet('/depot/transaktionen/neu') }
		: undefined}
	menu={[
		{
			label: commonTexts.createSecurity,
			icon: 'plus',
			href: '/depot/wertpapiere/neu',
			sheet: true
		},
		{ label: t.createSavingsPlan, icon: 'repeat', href: '/depot/sparplaene/neu', sheet: true }
	]}
>
	{#if !data.hasDepots}
		<EmptyState icon="trending" title={t.firstDepot} text={t.firstDepotHint}>
			<div class="flex flex-col gap-3">
				<Button onclick={() => openSheet('/konten/neu?art=brokerage')}>{t.addDepot}</Button>
				<Button variant="secondary" onclick={() => openSheet('/konten/neu?art=crypto_wallet')}
					>{t.addWallet}</Button
				>
			</div>
		</EmptyState>
	{:else if !data.hasSecurities}
		<EmptyState icon="trending" title={t.firstSecurity} text={t.firstSecurityHint}>
			<Button onclick={() => openSheet('/depot/wertpapiere/neu')}
				>{commonTexts.createSecurity}</Button
			>
		</EmptyState>
	{:else}
		<section aria-label={t.value}>
			<div class="px-1">
				<HeroAmount cents={data.totals.valueCents} testid="depot-total" />
				{#if data.positions.length > 0}
					<p class="mt-0.5 text-callout text-muted" data-testid="depot-gain">
						<span
							class={[
								'font-semibold tabular-nums',
								data.totals.gainCents < 0 ? 'text-negative' : 'text-positive'
							]}
							><span class="amount amount-lead"
								>{formatCents(data.totals.gainCents, { signed: true })}</span
							>{#if data.totals.gainBp !== null}{` (${formatPercentBp(data.totals.gainBp, { signed: true })})`}{/if}</span
						>
						{t.sincePurchase}
					</p>
				{/if}
			</div>
			{#if data.history.length > 0}
				<HistoryChart
					points={data.history}
					today={data.today}
					build={(visible) =>
						heroChart(visible, {
							name: t.worth,
							compare: {
								name: commonTexts.invested,
								values: visible.map((day) => day.investedCents)
							}
						})}
					label={t.curve}
				/>
				<ChartKey
					items={[
						{ label: t.worth, mark: 'line' },
						{ label: commonTexts.invested, mark: 'dashed', cents: data.totals.investedCents }
					]}
				/>
			{/if}
		</section>

		<div
			class="mt-10 grid grid-cols-1 items-start gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
		>
			<List header={t.positions} heading="section" testid="positions">
				{#each data.positions as position (position.key)}
					<ListRow href={`/depot/wertpapiere/${position.securityId}`}>
						<span class="line-clamp-2 block text-body break-words">{position.name}</span>
						<span class="block truncate text-subhead text-muted">{position.depotName}</span>
						{#snippet trailing()}
							<span class="text-right">
								<Amount cents={position.valueCents} class="block font-semibold" />
								{#if !position.hasPrice}
									<span class="block text-subhead text-muted">{t.noPrice}</span>
								{:else if position.gainBp !== null}
									<span
										class={[
											'block text-subhead tabular-nums',
											position.gainBp < 0 ? 'text-negative' : 'text-positive'
										]}>{formatPercentBp(position.gainBp, { signed: true })}</span
									>
								{/if}
							</span>
						{/snippet}
					</ListRow>
				{:else}
					<ListRow title={t.noPositions} />
				{/each}
			</List>

			<div class="min-w-0 space-y-10">
				<section aria-labelledby="income-heading">
					<h2 id="income-heading" class="sr-only lg:not-sr-only lg:px-1 lg:pb-2.5 lg:text-title2">
						{t.income}
					</h2>
					<div class="grid grid-cols-2 gap-3">
						<Tile href="/depot/analyse" title={commonTexts.dividends} amount={data.dividendsCents}>
							{#snippet note()}{t.inTotal}{/snippet}
						</Tile>
						<Tile href="/depot/analyse" title={t.realized} amount={data.realizedCents}>
							{#snippet note()}{t.fromSales}{/snippet}
						</Tile>
					</div>
				</section>

				{#if data.cash.length > 0}
					<List header={t.cashAccount} heading="section" testid="depot-cash">
						{#each data.cash as depot (depot.id)}
							<ListRow title={depot.name}>
								{#snippet trailing()}<Amount cents={depot.cashCents} />{/snippet}
							</ListRow>
						{/each}
					</List>
				{/if}

				<List header={t.more} heading="section">
					<ListRow href="/depot/analyse" title={commonTexts.analysis} subtitle={t.analysisHint} />
					<ListRow
						href="/depot/rebalancing"
						title={commonTexts.rebalancing}
						subtitle={t.rebalancingHint}
					/>
					<ListRow href="/depot/transaktionen" title={commonTexts.trades} />
					<ListRow href="/depot/wertpapiere" title={commonTexts.securities} />
					<ListRow href="/depot/sparplaene" title={commonTexts.savingsPlans} />
					<ListRow
						href="/depot/verkaufsrechner"
						title={commonTexts.saleCalculator}
						subtitle={t.saleHint}
					/>
				</List>
			</div>
		</div>
	{/if}
</Screen>
