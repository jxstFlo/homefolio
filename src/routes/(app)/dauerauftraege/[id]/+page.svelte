<script lang="ts">
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t } from '#lib/i18n/standingOrders/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as bookingsTexts } from '#lib/i18n/bookings/index.ts';
	import { enhance } from '$app/forms';
	import ActionSheet from '#lib/components/ui/ActionSheet.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import Amount from '#lib/components/ui/Amount.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Picker from '#lib/components/ui/Picker.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import Toggle from '#lib/components/ui/Toggle.svelte';
	import { formatDate } from '#lib/dates.ts';
	import { nextAmountChange } from '#lib/domain/amount-changes.ts';
	import { INTERVAL_LABELS } from '#lib/domain/recurring.ts';
	import { cents, formatCents } from '#lib/money/index.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import { CONTROL_FILL } from '#lib/ui/type-color.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const item = $derived(data.item);
	/** Starting values: the standing order, or details handed over by "Wiederholen". */
	const base = $derived(item ?? data.prefill);
	const formId = $props.id();
	const submit = formSubmit();
	let deleteForm: HTMLFormElement;
	let confirmDelete = $state(false);
	const raw = (key: string): string | undefined => {
		const entry = form?.values?.[key as keyof typeof form.values];
		return typeof entry === 'string' ? entry : undefined;
	};
	const planned = $derived(item && nextAmountChange(item.amounts, data.today));
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	/* svelte-ignore state_referenced_locally */
	let type = $state<'expense' | 'income' | 'transfer'>(
		(raw('type') as 'expense' | 'income' | 'transfer') ?? base?.type ?? 'expense'
	);
	/* svelte-ignore state_referenced_locally */
	let interval = $state(raw('interval') ?? item?.interval ?? 'monthly');
	/* svelte-ignore state_referenced_locally */
	let isSubscription = $state(
		form ? raw('isSubscription') === 'on' : (item?.isSubscription ?? false)
	);

	const TYPES = [
		{ value: 'income', label: commonTexts.income },
		{ value: 'expense', label: commonTexts.expense },
		{ value: 'transfer', label: commonTexts.transfer }
	] as const;
	const accountOptions = $derived(data.accounts.map((a) => ({ value: a.id, label: a.name })));
	const categoryOptions = $derived(
		data.categories
			.filter((c) => c.kind === type)
			.map((c) => ({ value: c.id, label: c.path, icon: c.icon, color: c.color }))
	);
	const intervalOptions = Object.entries(INTERVAL_LABELS).map(([value, label]) => ({
		value,
		label
	}));
</script>

<Screen
	title={item ? t.one : t.new}
	back={{ href: '/dauerauftraege', label: navigationTexts.standingOrders }}
	large={false}
	menu={item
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
		<List footer={item ? t.amountHint : undefined}>
			<TextField
				id={`${formId}-name`}
				label={commonTexts.name}
				name="name"
				placeholder={formsTexts.egRent}
				value={raw('name') ?? base?.name ?? ''}
				required
				error={errors.name}
			/>
			<TextField
				id={`${formId}-amount`}
				label={commonTexts.amount}
				name="amount"
				amount
				suffix="€"
				placeholder={formsTexts.zero}
				value={raw('amount') ??
					(base?.amountCents ? formatCents(cents(base.amountCents), { symbol: false }) : '')}
				required
				error={errors.amount}
			/>
			{#if item}
				<ListRow
					href={`/dauerauftraege/${item.id}/betraege`}
					title={planned ? t.plannedFrom(formatDate(planned.validFrom)) : t.changeLater}
					testid="planned-amount"
				>
					{#snippet trailing()}{#if planned}<Amount cents={planned.amountCents} />{/if}{/snippet}
				</ListRow>
			{/if}
		</List>
		<List>
			<Picker
				label={type === 'transfer' ? commonTexts.fromAccount : commonTexts.account}
				name="accountId"
				options={accountOptions}
				value={raw('accountId') ?? base?.accountId ?? data.accounts[0]?.id ?? ''}
				error={errors.accountId}
			/>
			{#if type === 'transfer'}
				<Picker
					label={commonTexts.toAccount}
					name="toAccountId"
					options={accountOptions}
					value={raw('toAccountId') ?? base?.toAccountId ?? ''}
					error={errors.toAccountId}
				/>
			{:else}
				{#key type}
					<Picker
						label={commonTexts.category}
						name="categoryId"
						options={categoryOptions}
						value={raw('categoryId') ?? base?.categoryId ?? ''}
						noneLabel={commonTexts.noCategory}
					/>
				{/key}
				<TextField
					id={`${formId}-payee`}
					label={type === 'income' ? bookingsTexts.payer : bookingsTexts.payee}
					name="payee"
					value={raw('payee') ?? base?.payee ?? ''}
				/>
			{/if}
		</List>
		<List footer={t.pastHint}>
			<Picker label={t.howOften} name="interval" options={intervalOptions} bind:value={interval} />
			<TextField
				id={`${formId}-startDate`}
				label={t.firstOn}
				name="startDate"
				type="date"
				value={raw('startDate') ?? base?.startDate ?? data.today}
				required
				error={errors.startDate}
			/>
			{#if interval !== 'weekly'}
				<TextField
					id={`${formId}-dayOfMonth`}
					label={t.dayOfMonth}
					name="dayOfMonth"
					inputmode="numeric"
					placeholder={formsTexts.likeStart}
					value={raw('dayOfMonth') ?? item?.dayOfMonth?.toString() ?? ''}
					error={errors.dayOfMonth}
					hint={t.lastDayHint}
				/>
			{/if}
			<TextField
				id={`${formId}-endDate`}
				label={commonTexts.endsOn}
				name="endDate"
				type="date"
				value={raw('endDate') ?? item?.endDate ?? ''}
				error={errors.endDate}
			/>
		</List>
		<List>
			<Toggle label={t.isSubscription} name="isSubscription" bind:checked={isSubscription} />
			{#if isSubscription}
				<TextField
					id={`${formId}-cancelByDate`}
					label={t.cancelUntil}
					name="cancelByDate"
					type="date"
					value={raw('cancelByDate') ?? item?.cancelByDate ?? ''}
					hint={t.cancelHint}
				/>
			{/if}
			<Toggle
				label={t.active}
				name="active"
				checked={form ? raw('active') === 'on' : (item?.active ?? true)}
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
