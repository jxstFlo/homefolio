<script lang="ts">
	import { enhance } from '$app/forms';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t } from '#lib/i18n/taxes/index.ts';
	import { formatDecimal } from '#lib/money/decimal.ts';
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
	/* svelte-ignore state_referenced_locally */
	let churchRate = $state(raw('churchRate') ?? String(data.churchRate));
</script>

<Screen
	title={commonTexts.churchTax}
	back={{ href: '/steuern', label: navigationTexts.taxes }}
	large={false}
>
	<form id={formId} method="POST" action="?/save" class="space-y-6" use:enhance={submit}>
		<div>
			<Segmented
				label={commonTexts.churchTax}
				name="churchRate"
				options={[
					{ value: '0', label: t.basics.none },
					{ value: '8', label: t.percent(8) },
					{ value: '9', label: t.percent(9) }
				]}
				bind:value={churchRate}
			/>
			<p class="mt-2 px-4 text-footnote text-muted">
				{t.basics.hint}
			</p>
		</div>
		{#if data.baseRateYear}
			<List footer={t.basics.baseRateHint}>
				<TextField
					id={`${formId}-baseRate`}
					label={t.baseRate(data.baseRateYear)}
					name="baseRate"
					inputmode="decimal"
					suffix="%"
					placeholder={t.basics.notKnown}
					value={raw('baseRate') ??
						(data.baseRateBp === null ? '' : formatDecimal(data.baseRateBp, 2, { minDecimals: 2 }))}
					error={errors.baseRate}
				/>
			</List>
		{/if}
	</form>
	{#snippet action()}
		<Button type="submit" form={formId}>{commonTexts.save}</Button>
	{/snippet}
</Screen>
