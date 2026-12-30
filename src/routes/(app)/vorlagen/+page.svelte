<script lang="ts">
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t } from '#lib/i18n/templates/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import Amount from '#lib/components/ui/Amount.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import IconBadge from '#lib/components/ui/IconBadge.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { cents } from '#lib/money/index.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<Screen
	title={navigationTexts.templates}
	back={{ href: '/mehr', label: navigationTexts.more }}
	add={{ label: t.add, onclick: () => openSheet('/vorlagen/neu') }}
>
	{#if data.templates.length === 0}
		<EmptyState icon="star" title={t.empty} text={t.emptyHint} />
	{:else}
		<List footer={t.hint}>
			{#each data.templates as template (template.id)}
				<ListRow
					href={`/vorlagen/${template.id}`}
					sheet
					chevron={false}
					title={template.name}
					subtitle={template.categoryName ?? commonTexts.noCategory}
				>
					{#snippet leading()}<IconBadge
							icon={template.categoryIcon}
							color={template.categoryColor}
						/>{/snippet}
					{#snippet trailing()}
						{#if template.amountCents !== null}
							<Amount
								cents={cents(
									template.type === 'income' ? template.amountCents : -template.amountCents
								)}
								tone="income"
								class="font-semibold"
							/>
						{:else}
							<span class="text-subhead text-muted">{t.amountOpen}</span>
						{/if}
					{/snippet}
				</ListRow>
			{/each}
		</List>
	{/if}
</Screen>
