<script lang="ts">
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t } from '#lib/i18n/trades/index.ts';
	import TradeList from '#lib/components/TradeList.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<Screen
	title={commonTexts.trades}
	back={{ href: '/depot', label: navigationTexts.portfolio }}
	privacy
	add={{ label: commonTexts.addTrade, onclick: () => openSheet('/depot/transaktionen/neu') }}
>
	{#if data.trades.length === 0}
		<EmptyState icon="trending" title={t.empty} text={t.emptyHint} />
	{:else}
		<TradeList rows={data.trades} />
	{/if}</Screen
>
