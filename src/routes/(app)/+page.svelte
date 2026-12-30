<script lang="ts">
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t } from '#lib/i18n/home/index.ts';
	import BudgetRing from '#lib/components/BudgetRing.svelte';
	import HistoryChart from '#lib/components/HistoryChart.svelte';
	import TransactionRow from '#lib/components/TransactionRow.svelte';
	import Amount from '#lib/components/ui/Amount.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Tile from '#lib/components/ui/Tile.svelte';
	import { heroChart } from '#lib/charts.ts';
	import { formatDate, formatDayHeading } from '#lib/dates.ts';
	import type { HomeBlock } from '#lib/domain/home-layout.ts';
	import { rangeChange, type HistoryRange } from '#lib/domain/networth.ts';
	import { cents, formatCents, formatPercentBp } from '#lib/money/index.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const RANGE_TEXT: Record<HistoryRange, string> = {
		'1M': t.in30Days,
		'6M': t.in6Months,
		YTD: t.sinceNewYear,
		'1J': t.inOneYear,
		Max: t.sinceStart
	};
	let range = $state<HistoryRange>('6M');
	const change = $derived(rangeChange(data.history, range, data.today, data.outside));
	const signed = (type: string, amount: number) => cents(type === 'income' ? amount : -amount);
</script>

{#snippet allLink(href: string, label: string)}
	<!-- negative margin: 44 px to tap without a taller heading -->
	<a
		{href}
		class="press relative -my-3 -mr-3 flex min-h-tap min-w-tap items-center justify-center rounded-full px-3 text-subhead text-accent"
		aria-label={label}>{commonTexts.all}</a
	>
{/snippet}

{#snippet budgets()}
	{#if !data.hasBudgets}
		<List header={navigationTexts.budgets} heading="section">
			<ListRow title={commonTexts.createBudget} href="/budgets">
				{#snippet leading()}<Icon name="plus" size={22} class="text-accent" />{/snippet}
			</ListRow>
		</List>
	{:else if data.budgets.length > 0}
		<section aria-labelledby="budgets-heading">
			<div class="flex items-baseline justify-between gap-3 px-1 pb-3">
				<h2 id="budgets-heading" class="text-title2">{navigationTexts.budgets}</h2>
				<p class="amount text-right text-subhead text-muted" data-testid="budgets-left">
					{data.budgetsLeftCents >= 0
						? commonTexts.left(formatCents(data.budgetsLeftCents))
						: commonTexts.tooMuch(formatCents(cents(-data.budgetsLeftCents)))}
				</p>
			</div>
			<ul class="-mx-1 grid grid-cols-5 gap-x-1 gap-y-3">
				{#each data.budgets as budget (budget.id)}
					<li class="min-w-0"><BudgetRing {budget} href="/budgets" /></li>
				{/each}
			</ul>
		</section>
	{/if}
{/snippet}

{#snippet month()}
	<Tile
		href="/auswertungen"
		title={data.monthName}
		amount={data.expenseCents}
		testid="month-expenses"
	>
		{#snippet note()}{t.spent}{/snippet}
	</Tile>
{/snippet}

{#snippet depot()}
	<Tile
		href="/depot"
		title={navigationTexts.portfolio}
		amount={data.depot?.valueCents ?? null}
		testid="depot-value"
	>
		{#snippet note()}
			{#if !data.depot}
				{t.stillEmpty}
			{:else if data.depot.gainBp === null}
				<Amount cents={data.depot.gainCents} tone="signed" />
			{:else}
				<span class={['tabular-nums', data.depot.gainBp < 0 ? 'text-negative' : 'text-positive']}
					>{formatPercentBp(data.depot.gainBp, { signed: true })}</span
				>
			{/if}
		{/snippet}
	</Tile>
{/snippet}

{#snippet recent()}
	<!-- bookings stay readable in privacy mode -->
	<div class="privacy-exempt min-w-0">
		<List header={t.recent} heading="section">
			{#snippet aside()}
				{#if data.recent.length > 0}{@render allLink('/buchungen', commonTexts.allBookings)}{/if}
			{/snippet}
			{#if data.recent.length === 0}
				<ListRow title={t.noBookings} />
			{:else}
				{#each data.recent as row (row.id)}
					<TransactionRow {row} plain />
				{/each}
			{/if}
		</List>
	</div>
{/snippet}

{#snippet upcoming()}
	<List header={t.upcoming} heading="section">
		{#if data.upcoming.length === 0}
			<ListRow title={t.nothingDue} />
		{:else}
			{#each data.upcoming as item (item.kind + item.id)}
				{#if item.kind === 'due'}
					<ListRow
						href={`/dauerauftraege/${item.id}`}
						sheet
						chevron={false}
						title={item.title}
						subtitle={formatDayHeading(item.date, data.today)}
					>
						{#snippet trailing()}<Amount
								cents={signed(item.type, item.amountCents)}
								tone={item.type === 'transfer' ? 'muted' : 'income'}
								class="font-semibold"
							/>{/snippet}
					</ListRow>
				{:else if item.kind === 'promo'}
					<ListRow
						href={`/konten/${item.accountId}/zinsen`}
						title={t.promoEnds(item.accountName)}
						subtitle={t.promoUntil(formatDate(item.date), formatPercentBp(item.nextRateBp))}
					/>
				{:else if item.kind === 'advance'}
					<ListRow
						href="/steuern"
						title={t.advanceTax(item.year)}
						subtitle={t.fromEstimated(formatDate(item.date))}
					>
						{#snippet trailing()}<Amount cents={item.taxCents} class="font-semibold" />{/snippet}
					</ListRow>
				{:else if item.kind === 'maturity'}
					<ListRow
						href={`/konten/${item.accountId}`}
						title={t.termEnds(item.accountName)}
						subtitle={commonTexts.onDay(formatDate(item.date))}
					>
						{#snippet trailing()}<Amount cents={item.totalCents} class="font-semibold" />{/snippet}
					</ListRow>
				{:else}
					<ListRow
						href={`/dauerauftraege/${item.id}`}
						sheet
						title={item.title}
						subtitle={commonTexts.untilDay(formatDate(item.date))}
					/>
				{/if}
			{/each}
		{/if}
	</List>
{/snippet}

{#snippet block(id: HomeBlock)}
	{#if id === 'budgets'}{@render budgets()}
	{:else if id === 'month'}{@render month()}
	{:else if id === 'depot'}{@render depot()}
	{:else if id === 'recent'}{@render recent()}
	{:else}{@render upcoming()}{/if}
{/snippet}

<Screen
	title={navigationTexts.overview}
	hero={data.hasAccounts ? commonTexts.netWorth : undefined}
	wide={data.hasAccounts}
	privacy
	refresh
>
	{#if !data.hasAccounts}
		<EmptyState icon="bank" title={t.firstAccount} text={t.firstAccountHint}>
			<Button href="/konten/neu">{commonTexts.createAccount}</Button>
		</EmptyState>
	{:else}
		<section aria-label={commonTexts.netWorth}>
			<div class="px-1">
				<HeroAmount cents={data.netWorthCents} testid="net-worth" />
				<p class="mt-0.5 min-h-[22px] text-callout text-muted" data-testid="range-change">
					{#if change}
						<Amount cents={change.changeCents} tone="signed" class="amount-lead font-semibold" />
						{change.since ? commonTexts.sinceDay(formatDate(change.since)) : RANGE_TEXT[range]}
						{#if change.outsideCents !== 0}
							<!-- the curve jumps there, so say why the change does not -->
							<span class="block text-footnote" data-testid="range-outside">
								{change.outsideCents > 0 ? t.withoutAdded : t.withoutRemoved}
								<Amount cents={cents(Math.abs(change.outsideCents))} />
							</span>
						{/if}
					{/if}
				</p>
			</div>
			<HistoryChart
				points={data.history}
				today={data.today}
				bind:range
				build={(visible) => heroChart(visible, { name: commonTexts.netWorth })}
				label={t.netWorthCurve}
			/>
		</section>

		{#if data.pendingCount + data.walletCount > 0}
			<List label={t.notices} class="mt-6">
				{#if data.walletCount > 0}
					<ListRow
						href="/buchungen"
						title={data.walletCount === 1 ? t.onePayment : t.payments(data.walletCount)}
					>
						{#snippet leading()}<Icon name="wallet" size={24} class="text-warning" />{/snippet}
					</ListRow>
				{/if}
				{#if data.pendingCount > 0}
					<ListRow
						href="/dauerauftraege"
						title={data.pendingCount === 1 ? t.onePending : t.pending(data.pendingCount)}
					>
						{#snippet leading()}<Icon name="clock" size={24} class="text-warning" />{/snippet}
					</ListRow>
				{/if}
			</List>
		{/if}

		<div
			class="mt-10 grid grid-cols-1 items-start gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
		>
			{#each data.sections as section (section.kind === 'tiles' ? section.blocks.join() : section.id)}
				{#if section.kind === 'tiles'}
					{@const heading = `glance-${section.blocks[0]}`}
					<section aria-labelledby={heading}>
						<h2 id={heading} class="sr-only lg:not-sr-only lg:px-1 lg:pb-3 lg:text-title2">
							{t.glance}
						</h2>
						<div class={['grid gap-3', section.blocks.length > 1 ? 'grid-cols-2' : 'grid-cols-1']}>
							{#each section.blocks as id (id)}{@render block(id)}{/each}
						</div>
					</section>
				{:else}
					{@render block(section.id)}
				{/if}
			{/each}
		</div>

		<div class="mt-10 flex justify-center">
			<Button size="regular" variant="secondary" onclick={() => openSheet('/uebersicht')}>
				{t.edit}
			</Button>
		</div>
	{/if}
</Screen>
