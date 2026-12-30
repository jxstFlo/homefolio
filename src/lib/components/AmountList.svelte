<script lang="ts">
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t } from '#lib/i18n/amounts/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { refreshAll } from '$app/navigation';
	import Amount from '#lib/components/ui/Amount.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { formatDate } from '#lib/dates.ts';
	import type { loadAmounts } from '#lib/server/amount-pages.ts';
	import { postAction } from '#lib/ui/actions.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';

	let { data }: { data: ReturnType<typeof loadAmounts> } = $props();
	const back = $derived(
		data.kind === 'order'
			? { href: '/dauerauftraege', label: navigationTexts.standingOrders }
			: { href: '/depot/sparplaene', label: commonTexts.savingsPlans }
	);

	const state = (entry: { state: string; until: string | null }) =>
		entry.state === 'planned'
			? commonTexts.planned
			: entry.state === 'current'
				? commonTexts.currentlyValid
				: commonTexts.untilDay(formatDate(entry.until!));

	async function remove(id: string) {
		const ok = await postAction('?/delete', { id });
		await refreshAll();
		toast(ok ? t.deleted : commonTexts.notWorked, { kind: ok ? 'ok' : 'error' });
	}
</script>

<Screen
	title={data.name}
	{back}
	privacy
	add={{ label: t.new, onclick: () => void openSheet(`${data.base}/neu`) }}
>
	<section class="mb-10 px-1" aria-label={t.today}>
		<HeroAmount cents={data.currentCents} testid="amount-now" />
		<p class="mt-0.5 text-callout text-muted" data-testid="amount-year">
			{data.intervalLabel}{#if data.yearCents !== null}, <Amount cents={data.yearCents} />
				{commonTexts.inTwelveMonths}{/if}
		</p>
	</section>

	<List
		header={t.all}
		heading="section"
		footer={data.changes.length === 0 ? t.emptyHint : t.hint}
		testid="amount-changes"
	>
		{#each data.changes as change (change.id)}
			<ListRow
				href={`${data.base}/${change.id}`}
				sheet
				title={commonTexts.fromDay(formatDate(change.validFrom))}
				subtitle={state(change)}
				dimmed={change.state === 'past'}
				actions={[
					{
						label: commonTexts.delete,
						icon: 'trash',
						tone: 'destructive',
						run: () => remove(change.id)
					}
				]}
			>
				{#snippet trailing()}<Amount cents={change.amountCents} class="font-semibold" />{/snippet}
			</ListRow>
		{/each}
		<ListRow
			title={data.changes.length === 0 ? t.current : t.first}
			subtitle={data.first.isCurrent
				? commonTexts.currentlyValid
				: commonTexts.untilDay(formatDate(data.first.until!))}
			dimmed={!data.first.isCurrent}
		>
			{#snippet trailing()}<Amount cents={data.first.amountCents} class="font-semibold" />{/snippet}
		</ListRow>
	</List>
</Screen>
