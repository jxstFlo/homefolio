<script lang="ts">
	import { t } from '#lib/i18n/budgets/index.ts';
	import { formatCents, type Cents } from '#lib/money/index.ts';
	import Ring from './ui/Ring.svelte';

	interface Props {
		budget: {
			categoryName: string;
			categoryIcon: string;
			availableCents: Cents;
			remainingCents: Cents;
			usedBp: number | null;
			level: 'ok' | 'warn' | 'over';
		};
		href: string;
	}

	let { budget, href }: Props = $props();
	/** From 10.000 € without cents: five amounts share the width of the phone (label: exact). */
	const amount = $derived.by(() => {
		const exact = formatCents(budget.remainingCents, { symbol: false });
		return Math.abs(budget.remainingCents) < 1_000_000 ? exact : exact.slice(0, -3);
	});
	const over = $derived(budget.remainingCents < 0);
	/** „Restaurant & Lieferdienst“ → „Restaurant“: five rings share the width of the phone. */
	const shortName = $derived(budget.categoryName.split(' & ')[0]);
	const label = $derived(
		(over ? t.ringOver : t.ringLeft)(
			budget.categoryName,
			formatCents(Math.abs(budget.remainingCents) as Cents),
			formatCents(budget.availableCents)
		)
	);
</script>

<!-- One budget at a glance: the ring fills with what is spent, the number is what is left. -->
<a
	{href}
	class="press relative flex min-w-0 flex-col items-center rounded-xl py-1 text-center text-fg"
	aria-label={label}
	data-testid="budget-ring"
	data-level={budget.level}
>
	<Ring
		icon={budget.categoryIcon}
		valueBp={budget.usedBp}
		level={budget.level}
		class="mb-2 size-[54px] md:size-[62px]"
	/>
	<span
		class={['amount text-subhead font-semibold tracking-tight', over && 'text-negative']}
		aria-hidden="true">{amount}</span
	>
	<span
		class="line-clamp-2 w-full text-footnote tracking-tight break-words hyphens-auto text-muted"
		aria-hidden="true">{shortName}</span
	>
</a>
