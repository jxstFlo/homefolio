<script lang="ts">
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t } from '#lib/i18n/accounts/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { enhance } from '$app/forms';
	import ActionSheet from '#lib/components/ui/ActionSheet.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { CATEGORY_COLORS } from '#lib/domain/categories.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const formId = $props.id();
	const submit = formSubmit();
	let deleteForm: HTMLFormElement;
	let confirmDelete = $state(false);
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const value = (key: 'name' | 'short' | 'color', fallback = '') => {
		const entry = form?.values?.[key as keyof typeof form.values];
		return typeof entry === 'string' ? entry : (data.bank?.[key] ?? fallback);
	};
	let color = $state(value('color', CATEGORY_COLORS[0]));
</script>

<Screen
	title={data.bank ? t.editBank : t.newBank}
	back={{ href: '/konten', label: navigationTexts.accounts }}
	large={false}
	menu={data.bank
		? [
				{
					label: t.deleteBank,
					icon: 'trash',
					destructive: true,
					run: () => (confirmDelete = true)
				}
			]
		: []}
>
	<form id={formId} method="POST" action="?/save" class="space-y-6" use:enhance={submit}>
		<List>
			<TextField
				id={`${formId}-name`}
				label={commonTexts.name}
				name="name"
				value={value('name')}
				placeholder={formsTexts.egBank}
				required
				error={errors.name}
			/>
			<TextField
				id={`${formId}-short`}
				label={t.shortName}
				name="short"
				value={value('short')}
				maxlength={4}
				error={errors.short}
				hint={t.shortNameHint}
			/>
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
							class="flex size-10 items-center justify-center rounded-full text-white ring-offset-2 ring-offset-surface peer-focus-visible:ring-2 peer-focus-visible:ring-accent"
							style:background-color={option}
						>
							{#if color === option}<Icon name="check" size={20} />{/if}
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
	<form bind:this={deleteForm} method="POST" action="?/delete" use:enhance={submit} hidden></form>

	{#snippet action()}
		<Button type="submit" form={formId}>{commonTexts.save}</Button>
	{/snippet}
</Screen>

{#if confirmDelete}
	<ActionSheet
		title={t.deleteBankAsk}
		message={t.deleteBankHint}
		nested
		actions={[{ label: t.deleteBank, destructive: true, run: () => deleteForm.requestSubmit() }]}
		onclose={() => (confirmDelete = false)}
	/>
{/if}
