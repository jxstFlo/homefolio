<script lang="ts">
	import { t } from '#lib/i18n/accounts/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { enhance } from '$app/forms';
	import DayList from '#lib/components/DayList.svelte';
	import HistoryChart from '#lib/components/HistoryChart.svelte';
	import TransactionRow from '#lib/components/TransactionRow.svelte';
	import UpcomingDays from '#lib/components/UpcomingDays.svelte';
	import ActionSheet, { type Action } from '#lib/components/ui/ActionSheet.svelte';
	import Amount from '#lib/components/ui/Amount.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { heroChart } from '#lib/charts.ts';
	import { formatDate, formatDayHeading } from '#lib/dates.ts';
	import { formatPercentBp } from '#lib/money/index.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const account = $derived(data.account);
	const submit = formSubmit();
	let actionForm: HTMLFormElement;
	let confirmDelete = $state(false);

	function run(action: string) {
		actionForm.action = action;
		actionForm.requestSubmit();
	}

	const canReconcile = $derived(account.type !== 'brokerage' && account.type !== 'crypto_wallet');
	const menu = $derived.by(() => {
		const list: Action[] = [
			{ label: t.edit, icon: 'pencil', href: `/konten/${account.id}/bearbeiten`, sheet: true }
		];
		if (canReconcile)
			list.push({
				label: t.adjust,
				icon: 'scale',
				href: `/konten/${account.id}/abgleichen`,
				sheet: true
			});
		else list.push({ label: t.toPortfolio, icon: 'trending', href: `/depot?konto=${account.id}` });
		list.push({
			label: commonTexts.allBookings,
			icon: 'list',
			href: `/buchungen?konto=${account.id}`
		});
		list.push(
			account.archived
				? { label: commonTexts.unarchive, icon: 'undo', run: () => run('?/unarchive') }
				: { label: commonTexts.archive, icon: 'archive', run: () => run('?/archive') }
		);
		list.push({
			label: t.delete,
			icon: 'trash',
			destructive: true,
			run: () => (confirmDelete = true)
		});
		return list;
	});
</script>

<Screen
	title={account.name}
	back={{ href: '/konten', label: navigationTexts.accounts }}
	{menu}
	privacy
	refresh
>
	<section class="mb-10" aria-label={t.currentState}>
		<div class="px-1">
			<p class="-mt-2 mb-3 text-subhead text-muted">
				{[account.typeLabel === account.name ? null : account.typeLabel, account.bankName]
					.filter(Boolean)
					.join(' · ') || t.currentState}
			</p>
			<HeroAmount cents={account.valueCents} testid="account-balance" />
			{#if account.archived}
				<p class="mt-1 text-subhead text-warning">{t.archived}</p>
			{/if}
			{#if !account.includeInNetWorth}
				<p class="mt-1 text-subhead text-muted">{t.notCounted}</p>
			{/if}
			{#if form?.errors?._form}
				<p class="mt-2 text-subhead text-negative" role="alert">{form.errors._form}</p>
			{/if}
		</div>
		{#if data.history.length > 1}
			<HistoryChart
				points={data.history}
				today={data.today}
				build={(visible) => heroChart(visible, { name: account.name })}
				label={t.curveOf(account.name)}
				height="13rem"
			/>
		{/if}
	</section>

	<div class="space-y-10">
		{#if !canReconcile}
			<List label={navigationTexts.portfolio} testid="depot-links">
				<ListRow
					href={`/depot/durchschau?konto=${account.id}`}
					title={commonTexts.insights}
					subtitle={t.insightsHint}
				>
					{#snippet leading()}<Icon name="pie" size={22} class="text-accent" />{/snippet}
				</ListRow>
				<ListRow href={`/depot?konto=${account.id}`} title={t.positions} subtitle={t.allPortfolios}>
					{#snippet leading()}<Icon name="trending" size={22} class="text-accent" />{/snippet}
				</ListRow>
			</List>
		{/if}

		{#if account.nextSettlementDate || account.interest}
			<List>
				{#if account.nextSettlementDate}
					<ListRow title={t.nextSettlement}>
						{#snippet trailing()}<span class="text-muted" data-testid="next-settlement"
								>{formatDate(account.nextSettlementDate!)}</span
							>{/snippet}
					</ListRow>
				{/if}
				{#if account.interest}
					{@const { rateBp, next, dueDate } = account.interest}
					<ListRow
						title={t.rate}
						subtitle={next
							? t.rateFrom(formatDate(next.date), formatPercentBp(next.rateBp))
							: undefined}
						href={`/konten/${account.id}/zinsen`}
						testid="interest-rate"
					>
						{#snippet trailing()}<span class="text-muted tabular-nums"
								>{rateBp === null ? t.enter : `${formatPercentBp(rateBp)} p. a.`}</span
							>{/snippet}
					</ListRow>
					{#if dueDate}
						<ListRow title={t.nextCredit}>
							{#snippet trailing()}<span class="text-muted" data-testid="next-interest"
									>{formatDate(dueDate)}</span
								>{/snippet}
						</ListRow>
					{/if}
				{/if}
				{#if account.maturity}
					{@const { date, totalCents } = account.maturity}
					<ListRow
						title={date > data.today ? t.amountAtEnd : t.termEnded}
						subtitle={commonTexts.onDay(formatDate(date))}
						testid="maturity"
					>
						{#snippet trailing()}<Amount cents={totalCents} class="font-semibold" />{/snippet}
					</ListRow>
				{/if}
			</List>
		{/if}

		<div class="space-y-6">
			<UpcomingDays groups={data.upcoming} word={data.word} hideAccount />
			<section class="space-y-4" aria-labelledby="recent-bookings">
				<h2 id="recent-bookings" class="px-1 text-title2">{t.latest}</h2>
				{#if data.recent.length === 0}
					<List label={t.latest}>
						<ListRow title={t.noBookings} />
					</List>
				{:else}
					<div class="space-y-6">
						{#each data.recent as group (group.date)}
							<DayList
								heading={formatDayHeading(group.date, data.today)}
								sumCents={group.sumCents}
								availableCents={group.availableCents}
								word={data.word}
							>
								{#each group.rows as row (row.id)}
									<TransactionRow {row} hideDay hideAccount />
								{/each}
							</DayList>
						{/each}
						{#if data.hasMore}
							<List label={navigationTexts.more}>
								<ListRow title={commonTexts.allBookings} href={`/buchungen?konto=${account.id}`} />
							</List>
						{/if}
					</div>
				{/if}
			</section>
		</div>
	</div>

	<form bind:this={actionForm} method="POST" action="?/archive" use:enhance={submit} hidden></form>
</Screen>

{#if confirmDelete}
	<ActionSheet
		title={t.deleteAsk(account.name)}
		message={t.deleteHint}
		actions={[{ label: t.delete, destructive: true, run: () => run('?/delete') }]}
		onclose={() => (confirmDelete = false)}
	/>
{/if}
