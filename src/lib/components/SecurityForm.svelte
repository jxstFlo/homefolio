<script lang="ts">
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t } from '#lib/i18n/securities/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as accountsTexts } from '#lib/i18n/accounts/index.ts';
	import { enhance } from '$app/forms';
	import type { SecurityKind } from '#lib/db/schema.ts';
	import {
		exemptPercent,
		TAX_CLASS_LABELS,
		taxClassesFor,
		type TaxClass
	} from '#lib/domain/tax-rules.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import List from './ui/List.svelte';
	import Picker from './ui/Picker.svelte';
	import TextField from './ui/TextField.svelte';
	import Toggle from './ui/Toggle.svelte';

	interface Security {
		name: string;
		isin: string | null;
		symbol: string | null;
		kind: string;
		currency: string;
		priceFetch: boolean;
		quantityDecimals: number;
		taxClass?: TaxClass | null;
		/** What the app uses while nothing is chosen. */
		suggestedTaxClass?: TaxClass;
	}

	interface Props {
		id: string;
		security: Security | null;
		kinds: { value: string; label: string }[];
		form?: { errors?: Record<string, string>; values?: Record<string, unknown> } | null;
	}

	let { id, security, kinds, form }: Props = $props();
	const submit = formSubmit();
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const DECIMAL_LABELS: Record<number, string> = {
		0: t.decimals0,
		6: t.decimals6,
		8: t.decimals8,
		18: t.decimals18
	};
	const decimalOptions = $derived([
		...(security ? [] : [{ value: '', label: t.decimalsAuto }]),
		...[...new Set([0, 2, 4, 6, 8, 10, 12, 18, ...(security ? [security.quantityDecimals] : [])])]
			.sort((a, b) => a - b)
			.map((n) => ({ value: String(n), label: DECIMAL_LABELS[n] ?? String(n) }))
	]);
	/* svelte-ignore state_referenced_locally */
	let kind = $state(
		typeof form?.values?.kind === 'string' ? form.values.kind : (security?.kind ?? 'etf')
	);
	const taxClasses = $derived(taxClassesFor(kind as SecurityKind));
	/** The suggestion belongs to the saved kind; after a change the app works it out again. */
	const suggested = $derived(
		security?.suggestedTaxClass && kind === security.kind ? security.suggestedTaxClass : null
	);
	const raw = (key: string): string | undefined => {
		const entry = form?.values?.[key];
		return typeof entry === 'string' ? entry : undefined;
	};
</script>

<form {id} method="POST" action="?/save" class="space-y-6" use:enhance={submit}>
	<List>
		<TextField
			id={`${id}-name`}
			label={commonTexts.name}
			name="name"
			placeholder={formsTexts.egEtf}
			value={raw('name') ?? security?.name ?? ''}
			required
			error={errors.name}
		/>
		<TextField
			id={`${id}-isin`}
			label="ISIN"
			name="isin"
			placeholder={formsTexts.egIsin}
			autocapitalize="characters"
			value={raw('isin') ?? security?.isin ?? ''}
			error={errors.isin}
		/>
		<Picker label={commonTexts.kind} name="kind" options={kinds} bind:value={kind} />
	</List>
	{#if taxClasses.length > 1}
		<List footer={t.taxClassHint}>
			<Picker
				label={t.taxClass}
				name="taxClass"
				noneLabel={suggested ? t.automaticAs(TAX_CLASS_LABELS[suggested]) : t.automatic}
				options={taxClasses.map((value) => ({
					value,
					label: TAX_CLASS_LABELS[value],
					detail: exemptPercent(value) ? t.taxFree(exemptPercent(value)) : undefined
				}))}
				value={raw('taxClass') ?? security?.taxClass ?? ''}
			/>
		</List>
	{/if}
	<List footer={t.decimalsHint}>
		<Picker
			label={t.decimals}
			name="quantityDecimals"
			options={decimalOptions}
			value={raw('quantityDecimals') ?? (security ? String(security.quantityDecimals) : '')}
			error={errors.quantityDecimals}
		/>
	</List>
	<List footer={t.tickerHint}>
		<TextField
			id={`${id}-symbol`}
			label={accountsTexts.ticker}
			name="symbol"
			placeholder={formsTexts.egTicker}
			autocapitalize="characters"
			value={raw('symbol') ?? security?.symbol ?? ''}
		/>
		<TextField
			id={`${id}-currency`}
			label={t.priceCurrency}
			name="currency"
			maxlength={3}
			autocapitalize="characters"
			value={raw('currency') ?? security?.currency ?? 'EUR'}
			required
			error={errors.currency}
		/>
		<Toggle
			label={t.fetchDaily}
			name="priceFetch"
			checked={form ? raw('priceFetch') === 'on' : (security?.priceFetch ?? true)}
		/>
	</List>
	{#if errors._form}<p class="px-4 text-footnote text-negative" role="alert">{errors._form}</p>{/if}
</form>
