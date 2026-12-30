<script lang="ts">
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t } from '#lib/i18n/amounts/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { enhance } from '$app/forms';
	import ActionSheet from '#lib/components/ui/ActionSheet.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { formatDate, isIsoDate } from '#lib/dates.ts';
	import { firstDueOnOrAfter } from '#lib/domain/amount-changes.ts';
	import { formatCents } from '#lib/money/index.ts';
	import type { loadAmountChange } from '#lib/server/amount-pages.ts';
	import { formSubmit } from '#lib/ui/forms.ts';

	interface Props {
		data: ReturnType<typeof loadAmountChange>;
		form?: { errors?: Record<string, string>; values?: Record<string, unknown> } | null;
	}
	let { data, form }: Props = $props();
	const formId = $props.id();
	const submit = formSubmit();
	const errors = $derived(form?.errors ?? {});
	const raw = (key: string): string | undefined => {
		const entry = form?.values?.[key];
		return typeof entry === 'string' ? entry : undefined;
	};
	/* svelte-ignore state_referenced_locally */
	let validFrom = $state(raw('validFrom') ?? data.change?.validFrom ?? data.suggestion);
	let deleteForm: HTMLFormElement;
	let confirmDelete = $state(false);

	/** The first booking with the new amount – a waiting one counts, too. */
	const firstRun = $derived(
		isIsoDate(validFrom)
			? (data.waiting.find((date) => date >= validFrom) ?? firstDueOnOrAfter(data.runs, validFrom))
			: null
	);
	const booking = $derived(data.kind === 'order' ? t.booking : t.run);
</script>

<Screen
	title={data.change ? t.change : t.new}
	back={{ href: data.base, label: t.all }}
	large={false}
	menu={data.change
		? [
				{
					label: t.delete,
					icon: 'trash',
					destructive: true,
					run: () => (confirmDelete = true)
				}
			]
		: undefined}
>
	<form id={formId} method="POST" action="?/save" class="space-y-6" use:enhance={submit}>
		<List
			header={data.name}
			footer={firstRun ? t.firstRun(booking, formatDate(firstRun)) : t.bookedStays}
		>
			<TextField
				id={`${formId}-amount`}
				label={commonTexts.amount}
				name="amount"
				amount
				suffix="€"
				placeholder={formsTexts.zero}
				value={raw('amount') ??
					(data.change ? formatCents(data.change.amountCents, { symbol: false }) : '')}
				required
				error={errors.amount}
			/>
			<TextField
				id={`${formId}-validFrom`}
				label={commonTexts.validFrom}
				name="validFrom"
				type="date"
				bind:value={validFrom}
				required
				error={errors.validFrom}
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
		message={t.deleteHint}
		nested
		actions={[
			{ label: commonTexts.delete, destructive: true, run: () => deleteForm.requestSubmit() }
		]}
		onclose={() => (confirmDelete = false)}
	/>
{/if}
