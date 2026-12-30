<script lang="ts">
	import { t } from '#lib/i18n/budgets/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { enhance } from '$app/forms';
	import ActionSheet from '#lib/components/ui/ActionSheet.svelte';
	import Amount from '#lib/components/ui/Amount.svelte';
	import BudgetRow from '#lib/components/BudgetRow.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import Toggle from '#lib/components/ui/Toggle.svelte';
	import { formatDate } from '#lib/dates.ts';
	import { formatCents } from '#lib/money/index.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const budget = $derived(data.budget);
	const query = $derived(`monat=${data.month}`);
	const formId = $props.id();
	const submit = formSubmit();
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	let deleteForm: HTMLFormElement;
	let confirmDelete = $state(false);
</script>

<Screen
	title={t.title(budget.categoryName)}
	back={{ href: `/budgets?${query}`, label: navigationTexts.budgets }}
	large={false}
	menu={[{ label: t.delete, icon: 'trash', destructive: true, run: () => (confirmDelete = true) }]}
>
	<div class="space-y-6">
		<List header={data.monthLabel}>
			<BudgetRow {budget} href={`/buchungen?kategorie=${budget.categoryId}&von=${data.month}-01`} />
		</List>

		{#if data.orders.count > 0}
			<List
				header={t.orders}
				footer={data.orders.over ? t.ordersOver(data.orders.over) : undefined}
				testid="budget-orders"
			>
				<ListRow title={t.inMonth(data.monthLabel)}>
					{#snippet trailing()}<Amount
							cents={data.orders.monthCents}
							class="font-semibold"
						/>{/snippet}
				</ListRow>
				{#each data.orders.changes as change (change.id)}
					<ListRow
						href={`/dauerauftraege/${change.id}/betraege`}
						title={change.name}
						subtitle={t.newAmountFrom(formatDate(change.validFrom))}
					>
						{#snippet trailing()}<span class="text-right"
								><Amount cents={change.newCents} class="block" /><span
									class="block text-footnote text-muted"
									>{t.insteadOf} <Amount cents={change.oldCents} /></span
								></span
							>{/snippet}
					</ListRow>
				{/each}
			</List>
		{/if}

		<form
			id={formId}
			method="POST"
			action={`?/save&${query}`}
			use:enhance={submit}
			class="space-y-6"
		>
			<List header={t.everyMonth}>
				<TextField
					id={`${formId}-amount`}
					label={t.perMonth}
					name="amount"
					amount
					suffix="€"
					value={formatCents(budget.defaultAmountCents, { symbol: false })}
					required
					error={errors.amount}
				/>
				<Toggle label={t.rollover} name="rollover" checked={budget.rollover} />
			</List>
		</form>

		<form method="POST" action={`?/override&${query}`} use:enhance={submit} class="space-y-3">
			<List header={t.onlyIn(data.monthLabel)} footer={t.exceptionHint}>
				<TextField
					id={`${formId}-override`}
					label={t.thisMonth}
					name="overrideAmount"
					amount
					suffix="€"
					placeholder={formatCents(budget.defaultAmountCents, { symbol: false })}
					value={budget.overridden ? formatCents(budget.budgetCents, { symbol: false }) : ''}
					error={errors.overrideAmount}
				/>
				<ListRow>
					<button
						type="submit"
						class="press relative min-h-tap w-full rounded-lg text-left text-body text-accent press-wide"
					>
						{t.saveException}
					</button>
				</ListRow>
			</List>
		</form>
	</div>
	<form
		bind:this={deleteForm}
		method="POST"
		action={`?/delete&${query}`}
		use:enhance={submit}
		hidden
	></form>

	{#snippet action()}
		<Button type="submit" form={formId}>{commonTexts.save}</Button>
	{/snippet}
</Screen>

{#if confirmDelete}
	<ActionSheet
		title={t.deleteAsk}
		nested
		actions={[{ label: t.delete, destructive: true, run: () => deleteForm.requestSubmit() }]}
		onclose={() => (confirmDelete = false)}
	/>
{/if}
