<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { t } from '#lib/i18n/navigation/index.ts';
	import { mobileMore } from '#lib/navigation.ts';

	const groups = [
		mobileMore.filter((item) => ['/budgets', '/dauerauftraege'].includes(item.href)),
		mobileMore.filter((item) =>
			['/depot', '/auswertungen', '/vermoegen', '/steuern'].includes(item.href)
		),
		mobileMore.filter((item) =>
			['/kategorien', '/vorlagen', '/empfaenger', '/einstellungen'].includes(item.href)
		)
	];
</script>

<Screen title={t.more} privacy>
	<nav class="space-y-8" aria-label={t.moreAreas}>
		{#each groups as group, index (index)}
			<List>
				{#each group as item (item.href)}
					<ListRow href={item.href} title={item.label}>
						{#snippet leading()}<Icon name={item.icon} size={24} class="text-accent" />{/snippet}
					</ListRow>
				{/each}
			</List>
		{/each}
	</nav>
</Screen>
