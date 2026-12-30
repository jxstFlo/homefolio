<script lang="ts">
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t } from '#lib/i18n/categories/index.ts';
	import IconBadge from '#lib/components/ui/IconBadge.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const sections = $derived([
		{ title: commonTexts.expenses, nodes: data.expense },
		{ title: commonTexts.incomes, nodes: data.income }
	]);
</script>

<Screen
	title={navigationTexts.categories}
	back={{ href: '/mehr', label: navigationTexts.more }}
	add={{ label: t.add, onclick: () => openSheet('/kategorien/neu') }}
>
	<div class="space-y-8">
		{#each sections as section (section.title)}
			<List header={section.title}>
				{#each section.nodes as node (node.category.id)}
					<ListRow
						href={`/kategorien/${node.category.id}`}
						sheet
						title={node.category.name}
						subtitle={node.category.archived ? 'archiviert' : undefined}
						dimmed={node.category.archived}
					>
						{#snippet leading()}<IconBadge
								icon={node.category.icon}
								color={node.category.color}
							/>{/snippet}
					</ListRow>
					{#each node.children as child (child.id)}
						<ListRow
							href={`/kategorien/${child.id}`}
							sheet
							title={child.name}
							subtitle={child.archived ? 'archiviert' : undefined}
							dimmed={child.archived}
						>
							{#snippet leading()}<span class="w-9 pl-4 text-muted" aria-hidden="true">↳</span
								>{/snippet}
						</ListRow>
					{/each}
				{/each}
			</List>
		{/each}
	</div>
</Screen>
