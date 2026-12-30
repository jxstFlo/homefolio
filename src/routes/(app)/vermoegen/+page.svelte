<script lang="ts">
	import Amount from '#lib/components/ui/Amount.svelte';
	import AmountText from '#lib/components/ui/AmountText.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import ProgressBar from '#lib/components/ui/ProgressBar.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { formatDate } from '#lib/dates.ts';
	import { t } from '#lib/i18n/assets/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { formatCents, formatPercentBp } from '#lib/money/index.ts';
	import { sheetLink } from '#lib/ui/sheets.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const rows = $derived([
		{ label: t.cash, cents: data.breakdown.cashCents },
		// the others only once there is something in them
		...[
			{ label: t.depots, cents: data.breakdown.depotCents },
			{ label: t.crypto, cents: data.breakdown.cryptoCents },
			{ label: t.assets, cents: data.breakdown.assetCents },
			{ label: t.loans, cents: data.breakdown.loanCents }
		].filter((row) => row.cents !== 0)
	]);
	const groups = $derived([
		{
			title: t.assets,
			items: data.assets,
			art: 'asset',
			empty: t.assetsEmpty,
			add: t.addAsset
		},
		{
			title: t.loans,
			items: data.loans,
			art: 'loan',
			empty: t.loansEmpty,
			add: t.addLoan
		}
	]);
</script>

<Screen
	title={navigationTexts.wealth}
	back={{ href: '/mehr', label: navigationTexts.more }}
	privacy
	refresh
	wide
	menu={[
		{ label: t.addGoal, icon: 'target', href: '/vermoegen/ziele/neu', sheet: true },
		{ label: t.addAsset, icon: 'car', href: '/konten/neu?art=asset', sheet: true },
		{ label: t.addLoan, icon: 'bank', href: '/konten/neu?art=loan', sheet: true }
	]}
>
	<section class="mb-8 px-1" aria-label={commonTexts.netWorth}>
		<HeroAmount cents={data.breakdown.netWorthCents} testid="networth-total" />
		<p class="mt-0.5 text-callout text-muted">{commonTexts.netWorth}</p>
	</section>

	<div
		class="grid grid-cols-1 items-start gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
	>
		<div class="min-w-0 space-y-10">
			<List label={t.composition}>
				{#each rows as row (row.label)}
					<ListRow title={row.label}>
						{#snippet trailing()}<Amount
								cents={row.cents}
								tone={row.cents < 0 ? 'signed' : 'plain'}
							/>{/snippet}
					</ListRow>
				{/each}
			</List>

			<List
				header={t.goals}
				heading="section"
				testid="goals"
				footer={data.goals.length === 0 ? t.goalsEmpty : undefined}
			>
				{#each data.goals as goal (goal.id)}
					<li>
						<a
							href={`/vermoegen/ziele/${goal.id}`}
							class="block row-press pl-4"
							onclick={sheetLink}
						>
							<span class="row-sep block py-3 pr-4">
								<!-- name and amount stay whole: the amount moves below a long name -->
								<span class="flex flex-wrap items-baseline justify-between gap-x-3">
									<span class="max-w-full min-w-0 text-body break-words"
										><AmountText text={goal.name} typed /></span
									>
									<span class="amount ml-auto text-right">
										<span class="font-semibold"
											>{formatCents(goal.currentCents, { symbol: false })}</span
										>
										<span class="text-subhead text-muted"> / {formatCents(goal.targetCents)}</span>
									</span>
								</span>
								<span class="mt-2 block">
									<ProgressBar
										valueBp={goal.progressBp}
										level={goal.reached ? 'done' : 'ok'}
										label={t.progressOf(goal.name)}
									/>
								</span>
								<span class="mt-1.5 block text-footnote text-muted">
									<span class="tabular-nums"
										>{formatPercentBp(Math.min(goal.progressBp, 10_000))}</span
									>
									{#if goal.reached}
										· <span class="text-positive">{t.reached}</span>
									{:else if goal.expectedDate}
										· {t.expectedBefore}
										<span class="amount">{formatCents(goal.monthlyRateCents ?? (0 as never))}</span>
										{t.expectedAfter(formatDate(goal.expectedDate))}
									{:else if goal.monthlyRateCents === null}
										· {t.noForecast}
									{:else}
										· {t.notGrowing}
									{/if}
									{#if goal.targetDate && !goal.reached}
										<span class={goal.onTrack === false ? 'text-warning' : ''}>
											· {t.targetDay(
												formatDate(goal.targetDate)
											)}{#if goal.requiredMonthlyCents !== null}{t.neededBefore}
												<span class="amount">{formatCents(goal.requiredMonthlyCents)}</span>
												{t.neededAfter}{/if}
										</span>
									{/if}
								</span>
							</span>
						</a>
					</li>
				{/each}
				<ListRow href="/vermoegen/ziele/neu" sheet chevron={false} title={t.addGoal}>
					{#snippet leading()}<Icon name="plus" size={22} class="text-accent" />{/snippet}
				</ListRow>
			</List>
		</div>
		<div class="min-w-0 space-y-10">
			{#each groups as group (group.title)}
				<List
					header={group.title}
					heading="section"
					footer={group.items.length === 0 ? group.empty : undefined}
				>
					{#each group.items as item (item.id)}
						<ListRow href={`/vermoegen/${item.id}`} title={item.name}>
							{#snippet trailing()}<Amount
									cents={item.valueCents}
									tone={item.valueCents < 0 ? 'signed' : 'plain'}
								/>{/snippet}
						</ListRow>
					{/each}
					<ListRow href={`/konten/neu?art=${group.art}`} sheet chevron={false} title={group.add}>
						{#snippet leading()}<Icon name="plus" size={22} class="text-accent" />{/snippet}
					</ListRow>
				</List>
			{/each}
		</div>
	</div>
</Screen>
