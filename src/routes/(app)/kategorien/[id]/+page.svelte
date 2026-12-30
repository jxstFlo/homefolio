<script lang="ts">
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as categoriesTexts } from '#lib/i18n/categories/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { CONTROL_FILL } from '#lib/ui/type-color.ts';
	import { enhance } from '$app/forms';
	import type { Action } from '#lib/components/ui/ActionSheet.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import List from '#lib/components/ui/List.svelte';
	import Picker from '#lib/components/ui/Picker.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import Sheet from '#lib/components/ui/Sheet.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { CATEGORY_COLORS, CATEGORY_ICONS } from '#lib/domain/categories.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const category = $derived(data.category);
	const formId = $props.id();
	const submit = formSubmit();
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const raw = (key: string): string | undefined => {
		const entry = form?.values?.[key as keyof typeof form.values];
		return typeof entry === 'string' ? entry : undefined;
	};
	/* svelte-ignore state_referenced_locally */
	let kind = $state<'expense' | 'income'>(
		(raw('kind') as 'expense' | 'income') ?? (category?.kind as 'expense' | 'income') ?? 'expense'
	);
	/* svelte-ignore state_referenced_locally */
	let color = $state(raw('color') ?? category?.color ?? CATEGORY_COLORS[0]);
	/* svelte-ignore state_referenced_locally */
	let icon = $state(raw('icon') ?? category?.icon ?? CATEGORY_ICONS[0]);
	let actionForm: HTMLFormElement;
	let mergeOpen = $state(false);
	let mergeTarget = $state('');

	const parentOptions = $derived(
		data.parents.filter((p) => p.kind === kind).map((p) => ({ value: p.id, label: p.name }))
	);
	const mergeOptions = $derived(data.mergeTargets.map((t) => ({ value: t.id, label: t.path })));
	const KINDS = [
		{ value: 'income', label: commonTexts.income },
		{ value: 'expense', label: commonTexts.expense }
	] as const;

	function run(action: string) {
		actionForm.action = action;
		actionForm.requestSubmit();
	}

	const menu = $derived.by((): Action[] => {
		if (!category) return [];
		return [
			category.archived
				? { label: commonTexts.unarchive, icon: 'undo', run: () => run('?/unarchive') }
				: { label: commonTexts.archive, icon: 'archive', run: () => run('?/archive') },
			{
				label: categoriesTexts.mergeMenu,
				icon: 'copy',
				destructive: true,
				run: () => (mergeOpen = true)
			}
		];
	});
</script>

<Screen
	title={category ? commonTexts.category : categoriesTexts.new}
	back={{ href: '/kategorien', label: navigationTexts.categories }}
	large={false}
	{menu}
>
	<form id={formId} method="POST" action="?/save" class="space-y-6" use:enhance={submit}>
		<Segmented
			options={KINDS}
			bind:value={kind}
			label={commonTexts.kind}
			name="kind"
			color={CONTROL_FILL}
		/>
		<List footer={category?.archived ? categoriesTexts.archivedHint : undefined}>
			<TextField
				id={`${formId}-name`}
				label={commonTexts.name}
				name="name"
				value={raw('name') ?? category?.name ?? ''}
				required
				error={errors.name}
			/>
			{#key kind}
				<Picker
					label={categoriesTexts.belongsTo}
					name="parentId"
					options={parentOptions}
					value={raw('parentId') ?? category?.parentId ?? ''}
					noneLabel={categoriesTexts.noParent}
				/>
			{/key}
		</List>
		<fieldset>
			<legend class="mb-2 px-4 text-subhead font-semibold text-muted">{commonTexts.color}</legend>
			<div class="grid grid-cols-6 gap-2 rounded-xl bg-surface p-3">
				{#each CATEGORY_COLORS as option (option)}
					<label class="flex aspect-square min-h-tap items-center justify-center">
						<input
							type="radio"
							name="color"
							value={option}
							class="peer sr-only"
							bind:group={color}
						/>
						<span
							class="flex size-10 items-center justify-center rounded-full text-white peer-focus-visible:ring-2 peer-focus-visible:ring-accent"
							style:background-color={option}
						>
							{#if color === option}<Icon name="check" size={20} />{/if}
						</span>
						<span class="sr-only">{option}</span>
					</label>
				{/each}
			</div>
		</fieldset>
		<fieldset>
			<legend class="mb-2 px-4 text-subhead font-semibold text-muted">{commonTexts.symbol}</legend>
			<div class="grid grid-cols-6 gap-2 rounded-xl bg-surface p-3">
				{#each CATEGORY_ICONS as option (option)}
					<label class="flex aspect-square min-h-tap items-center justify-center">
						<input type="radio" name="icon" value={option} class="peer sr-only" bind:group={icon} />
						<span
							class={[
								'flex size-11 items-center justify-center rounded-full peer-focus-visible:ring-2 peer-focus-visible:ring-accent',
								icon === option ? 'text-white' : 'bg-surface-2 text-muted'
							]}
							style:background-color={icon === option ? color : undefined}
						>
							<Icon name={option} size={22} />
						</span>
						<span class="sr-only">{option}</span>
					</label>
				{/each}
			</div>
		</fieldset>
		{#if errors._form}<p class="px-4 text-footnote text-negative" role="alert">
				{errors._form}
			</p>{/if}
	</form>
	<form bind:this={actionForm} method="POST" action="?/archive" use:enhance={submit} hidden>
		<input type="hidden" name="targetId" value={mergeTarget} />
	</form>

	{#snippet action()}
		<Button type="submit" form={formId}>{commonTexts.save}</Button>
	{/snippet}
</Screen>

{#if mergeOpen && category}
	<Sheet title={categoriesTexts.merge} nested onclose={() => (mergeOpen = false)}>
		<p class="mb-4 px-1 text-callout text-muted">
			{categoriesTexts.mergeHint(category.name)}
		</p>
		<List>
			<Picker label={categoriesTexts.target} options={mergeOptions} bind:value={mergeTarget} />
		</List>
		{#snippet footer()}
			<Button
				variant="destructive"
				disabled={!mergeTarget}
				onclick={() => {
					mergeOpen = false;
					run('?/merge');
				}}
			>
				{categoriesTexts.merge}
			</Button>
		{/snippet}
	</Sheet>
{/if}
