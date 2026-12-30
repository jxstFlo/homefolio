<script lang="ts">
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as portfolioTexts } from '#lib/i18n/portfolio/index.ts';
	import { t } from '#lib/i18n/savingsPlans/index.ts';
	import Amount from '#lib/components/ui/Amount.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { formatDate } from '#lib/dates.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<Screen
	title={commonTexts.savingsPlans}
	back={{ href: '/depot', label: navigationTexts.portfolio }}
	privacy
	add={{
		label: portfolioTexts.createSavingsPlan,
		onclick: () => openSheet('/depot/sparplaene/neu')
	}}
>
	<div class="space-y-8">
		{#if data.pendingCount > 0}
			<List>
				<ListRow
					href="/dauerauftraege"
					title={data.pendingCount === 1 ? t.oneWaiting : t.waiting(data.pendingCount)}
				>
					{#snippet leading()}<Icon name="clock" size={24} class="text-warning" />{/snippet}
				</ListRow>
			</List>
		{/if}

		{#if data.plans.length === 0}
			<EmptyState icon="repeat" title={t.empty} text={t.emptyHint} />
		{:else}
			<List>
				{#each data.plans as plan (plan.id)}
					<ListRow
						href={`/depot/sparplaene/${plan.id}`}
						sheet
						chevron={false}
						dimmed={!plan.active}
					>
						<span class="block text-body">{plan.securityName}</span>
						<span class="block text-subhead text-muted">
							{`${plan.intervalLabel} · ${plan.active ? formatDate(plan.nextDueDate) : commonTexts.ended} · ${plan.depotName}`}
						</span>
						{#if plan.planned}<span class="block text-subhead text-muted"
								>{t.fromDay(formatDate(plan.planned.validFrom))}
								<Amount cents={plan.planned.amountCents} /></span
							>{/if}
						{#snippet trailing()}<Amount cents={plan.amountCents} class="font-semibold" />{/snippet}
					</ListRow>
				{/each}
			</List>
		{/if}
	</div></Screen
>
