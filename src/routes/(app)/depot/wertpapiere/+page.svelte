<script lang="ts">
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t } from '#lib/i18n/securities/index.ts';
	import { t as portfolioTexts } from '#lib/i18n/portfolio/index.ts';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { formatDate } from '#lib/dates.ts';
	import { formatPrice } from '#lib/money/index.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<Screen
	title={commonTexts.securities}
	back={{ href: '/depot', label: navigationTexts.portfolio }}
	add={{ label: commonTexts.createSecurity, onclick: () => openSheet('/depot/wertpapiere/neu') }}
>
	{#if data.securities.length === 0}
		<EmptyState icon="trending" title={t.empty} text={t.emptyHint} />
	{:else}
		<List>
			{#each data.securities as security (security.id)}
				<ListRow
					href={`/depot/wertpapiere/${security.id}`}
					title={security.name}
					subtitle={`${security.kindLabel}${security.isin ? ` · ${security.isin}` : ''}`}
				>
					{#snippet trailing()}
						<span class="text-right">
							<span class="amount block"
								>{security.price !== null
									? formatPrice(security.price)
									: portfolioTexts.noPrice}</span
							>
							{#if security.priceDate}<span class="block text-footnote text-muted"
									>{formatDate(security.priceDate)}</span
								>{/if}
						</span>
					{/snippet}
				</ListRow>
			{/each}
		</List>
	{/if}</Screen
>
