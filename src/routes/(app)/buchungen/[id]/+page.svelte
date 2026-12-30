<script lang="ts">
	import { t } from '#lib/i18n/bookings/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { enhance } from '$app/forms';
	import Amount from '#lib/components/ui/Amount.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import ActionSheet, { type Action } from '#lib/components/ui/ActionSheet.svelte';
	import TransactionForm from '#lib/components/TransactionForm.svelte';
	import { formatDate } from '#lib/dates.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import { getSheetContext, openSheet } from '#lib/ui/sheets.svelte.ts';
	import { CONTROL_FILL } from '#lib/ui/type-color.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const formId = $props.id();
	const sheet = getSheetContext();
	const submit = formSubmit();
	let extraForm: HTMLFormElement;
	let confirmDelete = $state(false);
	/* svelte-ignore state_referenced_locally */
	let type = $state(data.values.type);

	function run(action: '?/delete' | '?/template') {
		extraForm.action = action;
		extraForm.requestSubmit();
	}

	async function duplicate() {
		const href = `/buchungen/neu?kopie=${data.values.id}`;
		if (sheet) {
			await sheet.close();
			await openSheet(href);
		} else {
			await openSheet(href);
		}
	}

	const menu = $derived.by(() => {
		const actions: Action[] = [];
		if (!data.readOnly) actions.push({ label: t.duplicate, icon: 'copy', run: duplicate });
		if (!data.readOnly && data.values.type !== 'transfer') {
			actions.push({ label: t.saveAsTemplate, icon: 'star', run: () => run('?/template') });
		}
		if (data.readOnly !== 'trade') {
			actions.push({
				label: t.deleteBooking,
				icon: 'trash',
				destructive: true,
				run: () => (confirmDelete = true)
			});
		}
		return actions;
	});
</script>

<Screen
	title={data.readOnly === 'adjustment' ? commonTexts.correction : navigationTexts.booking}
	back={{ href: '/buchungen', label: navigationTexts.bookings }}
	large={false}
	{menu}
>
	<div class="privacy-exempt space-y-6">
		{#if data.readOnly}
			<div class="py-4 text-center">
				<Amount cents={data.signedAmountCents} tone="signed" class="block text-amount-xl" />
				<p class="mt-1 text-body text-muted">
					{formatDate(data.date)}{data.note ? ` · ${data.note}` : ''}
				</p>
			</div>
			{#if data.readOnly === 'adjustment'}
				<p class="px-1 text-subhead text-muted">
					{t.correctionHint}
				</p>
			{:else}
				<List footer={t.changedInTrade}>
					<ListRow title={t.toTrade} href={`/depot/transaktionen/${data.tradeId}`} sheet />
				</List>
			{/if}
		{:else}
			{#if data.fromRecurring}
				<p class="px-1 text-subhead text-muted">
					{t.byStandingOrder}
				</p>
			{/if}
			<TransactionForm
				id={formId}
				values={data.values}
				accounts={data.accounts}
				categories={data.categories}
				errors={form?.errors}
				bind:type
			/>
		{/if}
		{#if form?.errors?._form && data.readOnly}
			<p class="px-1 text-footnote text-negative" role="alert">{form.errors._form}</p>
		{/if}
	</div>

	<form bind:this={extraForm} method="POST" action="?/delete" use:enhance={submit} hidden></form>

	{#snippet action()}
		{#if !data.readOnly}
			<Button
				type="submit"
				form={formId}
				icon="check"
				class="text-accent-fg"
				style={`background-color: ${CONTROL_FILL}`}
			>
				{commonTexts.save}
			</Button>
		{:else if data.readOnly === 'adjustment'}
			<Button variant="destructive" icon="trash" onclick={() => (confirmDelete = true)}>
				{t.deleteCorrection}
			</Button>
		{/if}
	{/snippet}
</Screen>

{#if confirmDelete}
	<ActionSheet
		title={t.deleteBookingAsk}
		message={t.canBeUndone}
		nested
		actions={[{ label: commonTexts.delete, destructive: true, run: () => run('?/delete') }]}
		onclose={() => (confirmDelete = false)}
	/>
{/if}
