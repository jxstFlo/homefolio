<script lang="ts">
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t } from '#lib/i18n/budgets/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { enhance } from '$app/forms';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import Picker from '#lib/components/ui/Picker.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import Toggle from '#lib/components/ui/Toggle.svelte';
	import { formSubmit } from '#lib/ui/forms.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const formId = $props.id();
	const submit = formSubmit();
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const options = $derived(
		data.categories.map((c) => ({ value: c.id, label: c.path, icon: c.icon, color: c.color }))
	);
	const raw = (key: string) => {
		const entry = form?.values?.[key as keyof typeof form.values];
		return typeof entry === 'string' ? entry : '';
	};
</script>

<Screen
	title={t.new}
	back={{ href: `/budgets?monat=${data.month}`, label: navigationTexts.budgets }}
	large={false}
>
	{#if data.categories.length === 0}
		<p class="px-1 text-body text-muted">{t.allTaken}</p>
	{:else}
		<form
			id={formId}
			method="POST"
			action={`?/create&monat=${data.month}`}
			class="space-y-6"
			use:enhance={submit}
		>
			<List footer={t.validFrom(data.monthLabel)}>
				<Picker
					label={commonTexts.category}
					name="categoryId"
					{options}
					value={raw('categoryId')}
					error={errors.categoryId}
				/>
				<TextField
					id={`${formId}-amount`}
					label={t.perMonth}
					name="amount"
					amount
					suffix="€"
					placeholder={formsTexts.zero}
					required
					error={errors.amount}
				/>
			</List>
			<List>
				<Toggle label={t.rollover} name="rollover" />
			</List>
			{#if errors._form}<p class="px-4 text-footnote text-negative" role="alert">
					{errors._form}
				</p>{/if}
		</form>
	{/if}
	{#snippet action()}
		{#if data.categories.length > 0}
			<Button type="submit" form={formId}>{commonTexts.createBudget}</Button>
		{/if}
	{/snippet}
</Screen>
