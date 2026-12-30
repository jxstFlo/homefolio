<script lang="ts">
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t } from '#lib/i18n/templates/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as bookingsTexts } from '#lib/i18n/bookings/index.ts';
	import { CONTROL_FILL } from '#lib/ui/type-color.ts';
	import { enhance } from '$app/forms';
	import ActionSheet from '#lib/components/ui/ActionSheet.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import Picker from '#lib/components/ui/Picker.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { formatCents } from '#lib/money/index.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const template = $derived(data.template);
	const formId = $props.id();
	const submit = formSubmit();
	let deleteForm: HTMLFormElement;
	let confirmDelete = $state(false);
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const raw = (key: string): string | undefined => {
		const entry = form?.values?.[key as keyof typeof form.values];
		return typeof entry === 'string' ? entry : undefined;
	};
	/* svelte-ignore state_referenced_locally */
	let type = $state<'expense' | 'income'>(
		(raw('type') as 'expense' | 'income') ?? template?.type ?? 'expense'
	);
	const TYPES = [
		{ value: 'income', label: commonTexts.income },
		{ value: 'expense', label: commonTexts.expense }
	] as const;
	const categoryOptions = $derived(
		data.categories
			.filter((c) => c.kind === type)
			.map((c) => ({ value: c.id, label: c.path, icon: c.icon, color: c.color }))
	);
	const accountOptions = $derived(data.accounts.map((a) => ({ value: a.id, label: a.name })));
</script>

<Screen
	title={template ? t.one : t.new}
	back={{ href: '/vorlagen', label: navigationTexts.templates }}
	large={false}
	menu={template
		? [
				{
					label: t.delete,
					icon: 'trash',
					destructive: true,
					run: () => (confirmDelete = true)
				}
			]
		: []}
>
	<form id={formId} method="POST" action="?/save" class="space-y-6" use:enhance={submit}>
		<Segmented
			options={TYPES}
			bind:value={type}
			label={commonTexts.kind}
			name="type"
			color={CONTROL_FILL}
		/>
		<List>
			<TextField
				id={`${formId}-name`}
				label={commonTexts.name}
				name="name"
				placeholder={formsTexts.egCoffee}
				value={raw('name') ?? template?.name ?? ''}
				required
				error={errors.name}
			/>
			<TextField
				id={`${formId}-amount`}
				label={commonTexts.amount}
				name="amount"
				amount
				suffix="€"
				placeholder="leer = jedes Mal eingeben"
				value={raw('amount') ??
					(template?.amountCents != null
						? formatCents(template.amountCents, { symbol: false })
						: '')}
				error={errors.amount}
			/>
		</List>
		<List footer={t.payeeHint}>
			{#key type}
				<Picker
					label={commonTexts.category}
					name="categoryId"
					options={categoryOptions}
					value={raw('categoryId') ?? template?.categoryId ?? ''}
					noneLabel={commonTexts.noCategory}
				/>
			{/key}
			<Picker
				label={commonTexts.account}
				name="accountId"
				options={accountOptions}
				value={raw('accountId') ?? template?.accountId ?? ''}
				noneLabel={t.defaultAccount}
			/>
			<TextField
				id={`${formId}-payee`}
				label={bookingsTexts.payee}
				name="payee"
				value={raw('payee') ?? template?.payee ?? ''}
			/>
		</List>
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
		title={t.deleteAsk}
		nested
		actions={[
			{ label: commonTexts.delete, destructive: true, run: () => deleteForm.requestSubmit() }
		]}
		onclose={() => (confirmDelete = false)}
	/>
{/if}
