<script lang="ts">
	import { t } from '#lib/i18n/home/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { enhance } from '$app/forms';
	import Button from '#lib/components/ui/Button.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import List from '#lib/components/ui/List.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Toggle from '#lib/components/ui/Toggle.svelte';
	import { moveItem } from '#lib/domain/accounts.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import { sortHandle } from '#lib/ui/sortable.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const formId = $props.id();
	const submit = formSubmit();

	/* svelte-ignore state_referenced_locally */
	let blocks = $state(data.blocks.map((block) => ({ ...block })));
	/* svelte-ignore state_referenced_locally */
	let budgets = $state(data.budgets.map((budget) => ({ ...budget })));
	const budgetsVisible = $derived(blocks.some((block) => block.id === 'budgets' && block.visible));

	const rows = () => [...document.querySelectorAll<HTMLElement>('[data-sort-block]')];
</script>

<Screen title={t.edit} back={{ href: '/', label: navigationTexts.overview }} large={false}>
	<form id={formId} method="POST" class="space-y-6" use:enhance={submit}>
		<List header={t.areas} footer={t.areasHint} testid="home-blocks">
			{#each blocks as block, index (block.id)}
				<Toggle
					label={block.label}
					name="show"
					value={block.id}
					bind:checked={block.visible}
					data-sort-block={block.id}
				>
					{#snippet trailing()}
						<input type="hidden" name="order" value={block.id} />
						<button
							type="button"
							class="flex size-tap shrink-0 cursor-grab touch-none items-center justify-center text-muted"
							aria-label={commonTexts.move(block.label)}
							{@attach sortHandle(index, {
								items: rows,
								onmove: (from, to) => (blocks = moveItem(blocks, from, to))
							})}
						>
							<Icon name="grip" size={22} />
						</button>
					{/snippet}
				</Toggle>
			{/each}
		</List>

		{#if budgets.length > 0}
			<!-- stays in the form when the part is off: the choice is kept for later -->
			<div class={[!budgetsVisible && 'hidden']}>
				<List header={t.budgets} footer={t.budgetsHint} testid="home-budgets">
					{#each budgets as budget (budget.id)}
						<Toggle
							label={budget.name}
							name="budget"
							value={budget.id}
							bind:checked={budget.chosen}
						/>
					{/each}
				</List>
			</div>
		{/if}
	</form>

	{#snippet action()}
		<Button type="submit" form={formId}>{commonTexts.save}</Button>
	{/snippet}
</Screen>
