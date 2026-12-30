<script lang="ts">
	import { enhance } from '$app/forms';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t } from '#lib/i18n/taxes/index.ts';
	import { formatCents, ZERO_CENTS, type Cents } from '#lib/money/index.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const formId = $props.id();
	const submit = formSubmit();
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const raw = (key: string): string | undefined => {
		const entry = (form?.values as Record<string, unknown> | undefined)?.[key];
		return typeof entry === 'string' ? entry : undefined;
	};
	const amount = (value: Cents) => (value === 0 ? '' : formatCents(value, { symbol: false }));
</script>

<Screen
	title={t.allowance.title}
	back={{ href: `/steuern?jahr=${data.year}`, label: navigationTexts.taxes }}
	large={false}
>
	<form id={formId} method="POST" action="?/save" class="space-y-6" use:enhance={submit}>
		<List
			header={data.bank.name}
			footer={t.allowance.hint(data.year, formatCents(data.limitCents))}
		>
			<TextField
				id={`${formId}-allowance`}
				label={commonTexts.amount}
				name="allowance"
				amount
				suffix="€"
				placeholder={formatCents(ZERO_CENTS, { symbol: false })}
				value={raw('allowance') ?? amount(data.allowanceCents)}
				error={errors.allowance}
			/>
		</List>
		<List footer={t.allowance.otherIncomeHint(data.year)}>
			<TextField
				id={`${formId}-otherIncome`}
				label={t.allowance.otherIncome(data.year)}
				name="otherIncome"
				amount
				suffix="€"
				placeholder={formatCents(ZERO_CENTS, { symbol: false })}
				value={raw('otherIncome') ?? amount(data.otherIncomeCents)}
				error={errors.otherIncome}
			/>
		</List>
	</form>
	{#snippet action()}
		<Button type="submit" form={formId}>{commonTexts.save}</Button>
	{/snippet}
</Screen>
