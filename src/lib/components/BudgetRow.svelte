<script lang="ts">
	import { t } from '#lib/i18n/budgets/index.ts';
	import { formatCents, type Cents } from '#lib/money/index.ts';
	import AmountText from '#lib/components/ui/AmountText.svelte';
	import Ring from './ui/Ring.svelte';
	import { sheetLink } from '#lib/ui/sheets.svelte.ts';

	interface Budget {
		categoryName: string;
		categoryIcon: string;
		availableCents: Cents;
		spentCents: Cents;
		remainingCents: Cents;
		carryCents: Cents;
		usedBp: number | null;
		level: 'ok' | 'warn' | 'over';
		perDayCents: Cents | null;
		overridden: boolean;
	}

	interface Props {
		budget: Budget;
		href: string;
		/** Open the link as a sheet (budget settings). */
		sheet?: boolean;
	}

	let { budget, href, sheet = false }: Props = $props();
	const over = $derived(budget.remainingCents < 0);
	const notes = $derived(
		[
			budget.carryCents > 0 ? t.carried(formatCents(budget.carryCents)) : null,
			budget.overridden ? t.exception : null
		].filter((note) => note !== null)
	);
</script>

<!-- The same ring as on the overview; what is left stands at the right, what is spent below the name. -->
<li>
	<a
		{href}
		class="flex items-stretch row-press pl-4 text-fg"
		data-testid="budget-row"
		onclick={sheet ? sheetLink : undefined}
	>
		<span class="flex items-center py-3 pr-3.5">
			<Ring
				icon={budget.categoryIcon}
				valueBp={budget.usedBp}
				level={budget.level}
				label={t.usedUp(budget.categoryName)}
			/>
		</span>
		<span class="row-sep flex min-w-0 flex-1 flex-col justify-center py-3 pr-4">
			<span class="flex items-baseline justify-between gap-x-3 max-[350px]:flex-wrap">
				<span class="line-clamp-2 min-w-0 text-body break-words">{budget.categoryName}</span>
				<span
					class={['amount shrink-0 text-right text-body font-semibold', over && 'text-negative']}
					>{formatCents((over ? -budget.remainingCents : budget.remainingCents) as Cents)}
					{over ? t.over : t.left}</span
				>
			</span>
			<span class="flex flex-wrap justify-between gap-x-3 text-footnote text-muted">
				<span class="amount"
					>{t.spentOf(
						formatCents(budget.spentCents, { symbol: false }),
						formatCents(budget.availableCents)
					)}</span
				>
				{#if budget.perDayCents !== null && budget.remainingCents > 0}
					<span class="amount">{t.perDay(formatCents(budget.perDayCents))}</span>
				{/if}
			</span>
			{#each notes as note (note)}<span class="block text-footnote text-muted"
					><AmountText text={note} /></span
				>{/each}
		</span>
	</a>
</li>
