<script lang="ts">
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t } from '#lib/i18n/budgets/index.ts';
	import BudgetRow from '#lib/components/BudgetRow.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import List from '#lib/components/ui/List.svelte';
	import PeriodNav from '#lib/components/ui/PeriodNav.svelte';
	import ProgressBar from '#lib/components/ui/ProgressBar.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { cents, formatCents } from '#lib/money/index.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const left = $derived(cents(data.total.availableCents - data.total.spentCents));
	const over = $derived(left < 0);
</script>

<Screen
	title={navigationTexts.budgets}
	back={{ href: '/mehr', label: navigationTexts.more }}
	privacy
	refresh
	add={{
		label: commonTexts.createBudget,
		onclick: () => openSheet(`/budgets/neu?monat=${data.month}`)
	}}
>
	<div class="mb-6">
		<PeriodNav
			title={data.monthLabel}
			label={t.chooseMonth}
			testid="budget-month"
			previous={{ href: `/budgets?monat=${data.previous}`, label: t.previousMonth }}
			next={{ href: `/budgets?monat=${data.next}`, label: t.nextMonth }}
		>
			{#if !data.isCurrent}
				<a
					href="/budgets"
					class="press relative inline-flex min-h-tap items-center rounded-full px-3 text-subhead text-accent"
					>{t.toCurrentMonth}</a
				>
			{/if}
		</PeriodNav>
	</div>

	{#if data.budgets.length === 0}
		<EmptyState icon="pie" title={t.empty} text={t.emptyHint} />
	{:else}
		<section class="mb-8 px-1" aria-label={t.total}>
			<HeroAmount cents={over ? cents(-left) : left} testid="budgets-total" />
			<p class={['mt-0.5 text-callout', over ? 'text-negative' : 'text-muted']}>
				{over ? t.overspent : t.left}
				<span class="amount text-muted">{t.of(formatCents(data.total.availableCents))}</span>
			</p>
			<div class="mt-4">
				<ProgressBar valueBp={data.total.usedBp} level={data.total.level} label={t.allUsed} />
			</div>
		</section>

		<List label={t.byCategory} footer={t.hint}>
			{#each data.budgets as budget (budget.id)}
				<BudgetRow {budget} href={`/budgets/${budget.id}?monat=${data.month}`} sheet />
			{/each}
		</List>
	{/if}
</Screen>
