<script lang="ts">
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t } from '#lib/i18n/savingsPlans/index.ts';
	import { t as standingOrdersTexts } from '#lib/i18n/standingOrders/index.ts';
	import { enhance } from '$app/forms';
	import ActionSheet from '#lib/components/ui/ActionSheet.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import Amount from '#lib/components/ui/Amount.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Picker from '#lib/components/ui/Picker.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import Toggle from '#lib/components/ui/Toggle.svelte';
	import { formatDate } from '#lib/dates.ts';
	import { nextAmountChange } from '#lib/domain/amount-changes.ts';
	import { INTERVAL_LABELS } from '#lib/domain/recurring.ts';
	import { formatCents } from '#lib/money/index.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const plan = $derived(data.plan);
	const formId = $props.id();
	const submit = formSubmit();
	let deleteForm: HTMLFormElement;
	let confirmDelete = $state(false);
	const raw = (key: string): string | undefined => {
		const entry = form?.values?.[key as keyof typeof form.values];
		return typeof entry === 'string' ? entry : undefined;
	};
	const planned = $derived(plan && nextAmountChange(plan.amounts, data.today));
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	/* svelte-ignore state_referenced_locally */
	let interval = $state(raw('interval') ?? plan?.interval ?? 'monthly');
	const intervalOptions = Object.entries(INTERVAL_LABELS).map(([value, label]) => ({
		value,
		label
	}));
	const securityOptions = $derived(data.securities.map((s) => ({ value: s.id, label: s.name })));
	const depotOptions = $derived(data.depots.map((d) => ({ value: d.id, label: d.name })));
	const accountOptions = $derived(data.accounts.map((a) => ({ value: a.id, label: a.name })));
</script>

<Screen
	title={plan ? commonTexts.savingsPlan : t.new}
	back={{ href: '/depot/sparplaene', label: commonTexts.savingsPlans }}
	large={false}
	menu={plan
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
		<List footer={plan ? t.amountHint : undefined}>
			<Picker
				label={commonTexts.security}
				name="securityId"
				options={securityOptions}
				value={raw('securityId') ?? plan?.securityId ?? ''}
				error={errors.securityId}
			/>
			<TextField
				id={`${formId}-amount`}
				label={t.amountEach}
				name="amount"
				amount
				suffix="€"
				placeholder={formsTexts.zero}
				value={raw('amount') ?? (plan ? formatCents(plan.amountCents, { symbol: false }) : '')}
				required
				error={errors.amount}
			/>
			{#if plan}
				<ListRow
					href={`/depot/sparplaene/${plan.id}/betraege`}
					title={planned
						? standingOrdersTexts.plannedFrom(formatDate(planned.validFrom))
						: standingOrdersTexts.changeLater}
					testid="planned-amount"
				>
					{#snippet trailing()}{#if planned}<Amount cents={planned.amountCents} />{/if}{/snippet}
				</ListRow>
			{/if}
		</List>
		<List>
			<Picker
				label={t.depot}
				name="accountId"
				options={depotOptions}
				value={raw('accountId') ?? plan?.accountId ?? data.depots[0]?.id ?? ''}
				error={errors.accountId}
			/>
			<Picker
				label={t.payFrom}
				name="fundingAccountId"
				options={accountOptions}
				value={raw('fundingAccountId') ?? plan?.fundingAccountId ?? ''}
				noneLabel={t.noCounter}
			/>
		</List>
		<List footer={t.unitsHint}>
			<Picker
				label={standingOrdersTexts.howOften}
				name="interval"
				options={intervalOptions}
				bind:value={interval}
			/>
			<TextField
				id={`${formId}-startDate`}
				label={t.firstOn}
				name="startDate"
				type="date"
				value={raw('startDate') ?? plan?.startDate ?? data.today}
				required
				error={errors.startDate}
			/>
			{#if interval !== 'weekly'}
				<TextField
					id={`${formId}-dayOfMonth`}
					label={standingOrdersTexts.dayOfMonth}
					name="dayOfMonth"
					inputmode="numeric"
					placeholder={formsTexts.likeStart}
					value={raw('dayOfMonth') ?? plan?.dayOfMonth?.toString() ?? ''}
					error={errors.dayOfMonth}
				/>
			{/if}
			<TextField
				id={`${formId}-endDate`}
				label={commonTexts.endsOn}
				name="endDate"
				type="date"
				value={raw('endDate') ?? plan?.endDate ?? ''}
				error={errors.endDate}
			/>
		</List>
		<List>
			<Toggle
				label={standingOrdersTexts.active}
				name="active"
				checked={form ? raw('active') === 'on' : (plan?.active ?? true)}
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
