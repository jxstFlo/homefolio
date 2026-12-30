<script lang="ts">
	import { t as accountsTexts } from '#lib/i18n/accounts/index.ts';
	import { t } from '#lib/i18n/interest/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { refreshAll } from '$app/navigation';
	import Amount from '#lib/components/ui/Amount.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { formatDate, formatDayMonth } from '#lib/dates.ts';
	import { formatPercentBp } from '#lib/money/index.ts';
	import { postAction } from '#lib/ui/actions.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const base = $derived(`/konten/${data.account.id}/zinsen`);
	const outlook = $derived(data.outlook);

	const STATE = {
		current: commonTexts.currentlyValid,
		after: t.afterwards,
		planned: commonTexts.planned,
		past: ''
	};

	async function remove(id: string) {
		const ok = await postAction('?/delete', { id });
		await refreshAll();
		toast(ok ? t.rateDeleted : commonTexts.notWorked, { kind: ok ? 'ok' : 'error' });
	}
</script>

<Screen
	title={commonTexts.interest}
	back={{ href: `/konten/${data.account.id}`, label: data.account.name }}
	privacy
	add={{
		label: t.new,
		onclick: () => void openSheet(`${base}/neu`)
	}}
>
	{#if data.rates.length === 0}
		<EmptyState icon="percent" title={t.empty} text={t.emptyHint}>
			<Button onclick={() => void openSheet(`${base}/neu`)}>{t.enter}</Button>
		</EmptyState>
	{:else}
		{#if outlook}
			<section class="mb-10" aria-label={accountsTexts.nextCredit}>
				<div class="px-1">
					<p class="-mt-2 mb-3 text-subhead text-muted">
						{t.nextCreditExpected(formatDate(outlook.dueDate))}
					</p>
					<HeroAmount cents={outlook.totalCents} testid="interest-outlook" />
				</div>
				<List class="mt-6" label={t.parts} footer={t.partsHint} testid="interest-segments">
					{#each outlook.segments as segment (segment.from)}
						<ListRow
							title={commonTexts.range(formatDayMonth(segment.from), formatDate(segment.to))}
							subtitle={t.segment(segment.days, formatPercentBp(segment.rateBp))}
						>
							{#snippet trailing()}<Amount cents={segment.cents} class="font-semibold" />{/snippet}
						</ListRow>
					{/each}
				</List>
			</section>
		{/if}

		<List header={t.rates} heading="section" footer={t.ratesHint} testid="interest-rates">
			{#each data.rates as rate (rate.id)}
				<ListRow
					href={`${base}/${rate.id}`}
					sheet
					title={rate.validUntil
						? t.promoRate(formatPercentBp(rate.rateBp))
						: formatPercentBp(rate.rateBp)}
					subtitle={rate.validUntil
						? commonTexts.range(formatDate(rate.validFrom), formatDate(rate.validUntil))
						: commonTexts.fromDay(formatDate(rate.validFrom))}
					dimmed={rate.state === 'past'}
					actions={[
						{
							label: commonTexts.delete,
							icon: 'trash',
							tone: 'destructive',
							run: () => remove(rate.id)
						}
					]}
				>
					{#snippet trailing()}<span
							class={['text-subhead', rate.state === 'current' ? 'text-fg' : 'text-muted']}
							>{STATE[rate.state]}</span
						>{/snippet}
				</ListRow>
			{/each}
		</List>
	{/if}
</Screen>
