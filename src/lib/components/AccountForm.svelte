<script lang="ts" module>
	import type { AssetUnit, PriceSource, QuantityChange } from '#lib/domain/asset-price.ts';
	import type { Quantity } from '#lib/money/index.ts';

	/** Price link of a "Sachwert" (null = fixed value). */
	export interface PriceLinkValues {
		source: PriceSource;
		ticker: string | null;
		currency: string;
		/** At the start; `changes` came later. */
		quantity: Quantity;
		unit: AssetUnit;
		priceUnit: AssetUnit;
		finenessE4: number | null;
		premiumBp: number;
		changes: QuantityChange[];
	}

	export interface PreviewPrices {
		metals: Partial<Record<string, { priceEur: Price; date: string }>>;
		tickers: { symbol: string; currency: string; priceEur: Price; date: string }[];
	}
</script>

<script lang="ts">
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t } from '#lib/i18n/accounts/index.ts';
	import { enhance } from '$app/forms';
	import { formatDate } from '#lib/dates.ts';
	import {
		ASSET_UNIT_LABELS,
		formatFineness,
		formatPremium,
		linkedValueCents,
		METAL_PRICE_UNIT,
		METALS,
		parseFineness,
		parsePremium,
		quantityOn,
		unitsCompatible
	} from '#lib/domain/asset-price.ts';
	import {
		absCents,
		cents,
		formatCents,
		formatPercentBp,
		formatPrice,
		DEFAULT_DECIMALS,
		parseQuantity,
		quantityInput,
		type Cents,
		type Price,
		ZERO_CENTS
	} from '#lib/money/index.ts';
	import Amount from './ui/Amount.svelte';
	import Segmented from './ui/Segmented.svelte';
	import { formSubmit } from '#lib/ui/forms.ts';
	import List from './ui/List.svelte';
	import ListRow from './ui/ListRow.svelte';
	import Picker from './ui/Picker.svelte';
	import TextField from './ui/TextField.svelte';
	import Toggle from './ui/Toggle.svelte';

	interface Account {
		id: string;
		name: string;
		bankId: string | null;
		type: string;
		openingBalanceCents: Cents;
		openingDate: string;
		includeInNetWorth: boolean;
		settlementDay: number | null;
		settlementAccountId: string | null;
		nextSettlementDate: string | null;
		maturityDate: string | null;
		/** Null until the first rate is entered. */
		interest: { rateBp: number | null; dueDate: string | null } | null;
	}

	interface Props {
		id: string;
		account: Account | null;
		priceLink?: PriceLinkValues | null;
		previewPrices?: PreviewPrices;
		priceFetchEnabled?: boolean;
		banks: { id: string; name: string }[];
		types: { value: string; label: string }[];
		fundingAccounts: { id: string; name: string }[];
		today: string;
		presetType?: string | null;
		presetBankId?: string | null;
		form?: { errors?: Record<string, string>; values?: Record<string, unknown> } | null;
	}

	let {
		id,
		account,
		priceLink = null,
		previewPrices = { metals: {}, tickers: [] },
		priceFetchEnabled = true,
		banks,
		types,
		fundingAccounts,
		today,
		presetType,
		presetBankId,
		form
	}: Props = $props();

	const submit = formSubmit();
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const raw = (key: string): string | undefined => {
		const entry = form?.values?.[key];
		return typeof entry === 'string' ? entry : undefined;
	};
	/* svelte-ignore state_referenced_locally */
	let accountType = $state(raw('type') ?? account?.type ?? presetType ?? 'checking');
	/* svelte-ignore state_referenced_locally */
	let bankId = $state(raw('bankId') ?? account?.bankId ?? presetBankId ?? '');

	/** A debt is typed without a minus sign, as on the page of the loan; the server adds it. */
	const isLoan = $derived(accountType === 'loan');
	const shownBalance = $derived(
		account
			? isLoan
				? absCents(account.openingBalanceCents)
				: account.openingBalanceCents
			: cents(0)
	);

	// --- Sachwert: fixed value or linked to a price (with a live preview of the value) ---------
	/* svelte-ignore state_referenced_locally */
	let valuation = $state<'fixed' | 'price'>(
		(raw('valuation') as 'fixed' | 'price' | undefined) ?? (priceLink ? 'price' : 'fixed')
	);
	/* svelte-ignore state_referenced_locally */
	let source = $state<string>(raw('priceSource') ?? priceLink?.source ?? 'gold');
	/* svelte-ignore state_referenced_locally */
	let ticker = $state(raw('ticker') ?? priceLink?.ticker ?? '');
	/* svelte-ignore state_referenced_locally */
	let currency = $state(raw('tickerCurrency') ?? priceLink?.currency ?? 'EUR');
	/* svelte-ignore state_referenced_locally */
	let priceUnit = $state<string>(raw('priceUnit') ?? priceLink?.priceUnit ?? 'piece');
	/* svelte-ignore state_referenced_locally */
	let quantity = $state(raw('quantity') ?? (priceLink ? quantityInput(priceLink.quantity) : ''));
	/* svelte-ignore state_referenced_locally */
	let unit = $state<string>(raw('unit') ?? priceLink?.unit ?? 'oz');
	/* svelte-ignore state_referenced_locally */
	let fineness = $state(raw('fineness') ?? formatFineness(priceLink?.finenessE4 ?? null));
	/* svelte-ignore state_referenced_locally */
	let premium = $state(raw('premium') ?? formatPremium(priceLink?.premiumBp ?? 0));

	const metal = $derived(source !== 'ticker');
	const sourceOptions = [
		...Object.entries(METALS).map(([value, entry]) => ({ value, label: entry.label })),
		{ value: 'ticker', label: t.ownTicker }
	];
	const unitOptions = $derived(
		(Object.entries(ASSET_UNIT_LABELS) as [AssetUnit, string][])
			.filter(([value]) => !metal || value !== 'piece')
			.map(([value, label]) => ({ value, label: value === 'oz' ? t.ounce : label }))
	);
	const priceUnitOptions = (Object.entries(ASSET_UNIT_LABELS) as [AssetUnit, string][]).map(
		([value, label]) => ({ value, label })
	);
	const currencyOptions = ['EUR', 'USD', 'CHF', 'GBP'].map((code) => ({
		value: code,
		label: code
	}));

	// a metal is weighed: "Stück" is not possible there
	$effect(() => {
		if (metal && unit === 'piece') unit = 'oz';
	});

	const knownPrice = $derived(
		metal
			? (previewPrices.metals[source] ?? null)
			: (previewPrices.tickers.find(
					(entry) => entry.symbol === ticker.trim().toUpperCase() && entry.currency === currency
				) ?? null)
	);
	const effectivePriceUnit = $derived<AssetUnit>(
		metal ? METAL_PRICE_UNIT : (priceUnit as AssetUnit)
	);
	const preview = $derived.by((): { valueCents: Cents | null; problem: string | null } => {
		const qty = parseQuantity(quantity, DEFAULT_DECIMALS);
		if (qty === null || qty <= 0n) return { valueCents: null, problem: null };
		const fine = parseFineness(fineness);
		const prem = parsePremium(premium);
		if (fine === undefined || prem === undefined) return { valueCents: null, problem: null };
		if (!unitsCompatible(unit as AssetUnit, effectivePriceUnit))
			return {
				valueCents: null,
				problem: t.unitsNoWeight
			};
		if (!knownPrice) return { valueCents: null, problem: null };
		return {
			valueCents: linkedValueCents(
				{
					quantity: quantityOn(
						{ quantity: qty, unit: unit as AssetUnit },
						priceLink?.changes ?? [],
						today
					),
					unit: unit as AssetUnit,
					priceUnit: effectivePriceUnit,
					finenessE4: fine,
					premiumBp: prem
				},
				knownPrice.priceEur
			),
			problem: null
		};
	});

	const bankOptions = $derived([
		...banks.map((bank) => ({ value: bank.id, label: bank.name })),
		{ value: 'neu', label: t.newBankOption }
	]);
	const fundingOptions = $derived(fundingAccounts.map((a) => ({ value: a.id, label: a.name })));
</script>

<form {id} method="POST" action="?/save" class="space-y-6" use:enhance={submit}>
	<List>
		<TextField
			id={`${id}-name`}
			label={commonTexts.name}
			name="name"
			value={raw('name') ?? account?.name ?? ''}
			placeholder={formsTexts.egAccount}
			required
			error={errors.name}
		/>
		<Picker
			label={t.bank}
			name="bankId"
			options={bankOptions}
			bind:value={bankId}
			noneLabel={t.withoutBank}
			testid="bank-picker"
		/>
		{#if bankId === 'neu'}
			<TextField
				id={`${id}-newBankName`}
				label={t.newBankName}
				name="newBankName"
				placeholder={formsTexts.egBank}
				maxlength={60}
				value={raw('newBankName') ?? ''}
				error={errors.newBankName}
			/>
		{/if}
		<Picker
			label={t.accountType}
			name="type"
			options={types}
			bind:value={accountType}
			testid="type-picker"
		/>
	</List>

	{#if accountType === 'asset'}
		<List
			header={t.valuation}
			footer={valuation === 'price' ? t.valuationPriceHint : t.valuationHandHint}
		>
			<li class="list-none px-4 py-2.5">
				<Segmented
					label={t.valuation}
					name="valuation"
					options={[
						{ value: 'fixed', label: t.fixedValue },
						{ value: 'price', label: t.linkedToPrice }
					]}
					bind:value={valuation}
				/>
			</li>
		</List>
	{/if}

	{#if accountType === 'asset' && valuation === 'price'}
		<List header={t.price}>
			<Picker
				label={t.priceSource}
				name="priceSource"
				options={sourceOptions}
				bind:value={source}
				error={errors.priceSource}
				testid="price-source"
			/>
			{#if !metal}
				<TextField
					id={`${id}-ticker`}
					label={t.ticker}
					name="ticker"
					bind:value={ticker}
					placeholder={formsTexts.egGoldTicker}
					autocapitalize="characters"
					autocomplete="off"
					error={errors.ticker}
				/>
				<Picker
					label={t.currency}
					name="tickerCurrency"
					options={currencyOptions}
					bind:value={currency}
				/>
				<Picker
					label={t.pricePer}
					name="priceUnit"
					options={priceUnitOptions}
					bind:value={priceUnit}
				/>
			{/if}
		</List>

		<List header={t.holding} footer={t.finenessHint}>
			<TextField
				id={`${id}-quantity`}
				label={priceLink ? t.quantityAtStart : t.quantity}
				name="quantity"
				amount
				bind:value={quantity}
				placeholder={t.quantityExample}
				required
				error={errors.quantity}
				hint={priceLink ? t.quantityHint : undefined}
			/>
			<Picker
				label={t.unit}
				name="unit"
				options={unitOptions}
				bind:value={unit}
				error={errors.unit}
			/>
			<TextField
				id={`${id}-fineness`}
				label={t.fineness}
				name="fineness"
				inputmode="decimal"
				suffix="‰"
				bind:value={fineness}
				placeholder={formsTexts.egFineness}
				error={errors.fineness}
			/>
			<TextField
				id={`${id}-premium`}
				label={t.premium}
				name="premium"
				inputmode="decimal"
				suffix="%"
				bind:value={premium}
				placeholder={formsTexts.egPremium}
				error={errors.premium}
			/>
		</List>

		<section class="rounded-md bg-surface px-4 py-3" aria-live="polite" data-testid="price-preview">
			<p class="text-subhead text-muted">{t.currentValue}</p>
			{#if preview.valueCents !== null}
				<Amount cents={preview.valueCents} class="mt-0.5 block text-title2 font-semibold" />
			{:else}
				<p class="mt-0.5 text-title2 font-semibold text-muted">–</p>
			{/if}
			<p class="mt-1 text-footnote text-muted">
				{#if preview.problem}
					{preview.problem}
				{:else if knownPrice}
					{(metal || currency !== 'EUR' ? t.priceConverted : t.priceKnown)(
						metal ? METALS[source as keyof typeof METALS].label : ticker.trim().toUpperCase(),
						formatPrice(knownPrice.priceEur),
						ASSET_UNIT_LABELS[effectivePriceUnit],
						formatDate(knownPrice.date)
					)}
				{:else if !priceFetchEnabled}
					{t.priceFetchOff}
				{:else}
					{t.noPriceYet}
				{/if}
			</p>
		</section>
	{/if}

	<List>
		{#if (accountType === 'asset' && valuation === 'price') || accountType === 'crypto_wallet'}
			<!-- a wallet holds coins, no euros; a linked asset gets its value from the price -->
			<input
				type="hidden"
				name="openingBalance"
				value={formatCents(account?.openingBalanceCents ?? ZERO_CENTS, { symbol: false })}
			/>
		{:else}
			<TextField
				id={`${id}-openingBalance`}
				label={isLoan ? t.debtLeft : t.openingBalance}
				name="openingBalance"
				amount
				suffix="€"
				value={raw('openingBalance') ??
					formatCents(account ? shownBalance : ZERO_CENTS, { symbol: false })}
				required
				error={errors.openingBalance}
				hint={isLoan ? t.debtHint : undefined}
			/>
		{/if}
		<TextField
			id={`${id}-openingDate`}
			label={accountType === 'asset' && valuation === 'price' ? t.ownedSince : t.startDate}
			name="openingDate"
			type="date"
			value={raw('openingDate') ?? account?.openingDate ?? today}
			required
			error={errors.openingDate}
		/>
	</List>

	{#if accountType === 'credit_card'}
		<List header={t.autoSettlement} footer={t.autoSettlementHint}>
			<TextField
				id={`${id}-settlementDay`}
				label={t.settlementDay}
				name="settlementDay"
				inputmode="numeric"
				placeholder={t.settlementEmpty}
				value={raw('settlementDay') ?? account?.settlementDay?.toString() ?? ''}
				error={errors.settlementDay}
				hint={t.lastDayHint}
			/>
			<Picker
				label={t.settleFrom}
				name="settlementAccountId"
				options={fundingOptions}
				value={raw('settlementAccountId') ?? account?.settlementAccountId ?? ''}
				error={errors.settlementAccountId}
			/>
		</List>
		{#if account?.nextSettlementDate}
			<p class="-mt-4 px-4 text-footnote text-muted" data-testid="next-settlement">
				{t.nextSettlementOn(formatDate(account.nextSettlementDate))}
			</p>
		{/if}
	{:else if accountType === 'savings' || accountType === 'fixed_deposit'}
		{#if accountType === 'fixed_deposit'}
			<List header={t.term} footer={t.termHint}>
				<TextField
					id={`${id}-maturityDate`}
					label={commonTexts.endsOn}
					name="maturityDate"
					type="date"
					value={raw('maturityDate') ?? account?.maturityDate ?? ''}
					error={errors.maturityDate}
				/>
			</List>
		{/if}
		<List
			header={commonTexts.interest}
			footer={accountType === 'savings' ? t.interestMonthly : t.interestYearly}
		>
			{#if account?.interest}
				<ListRow href={`/konten/${account.id}/zinsen`} title={t.rate} subtitle={t.rateHint}>
					{#snippet trailing()}<span class="text-muted tabular-nums"
							>{formatPercentBp(account!.interest!.rateBp ?? 0)}</span
						>{/snippet}
				</ListRow>
			{:else}
				<TextField
					id={`${id}-interestRate`}
					label={t.ratePerYear}
					name="interestRate"
					inputmode="decimal"
					suffix="%"
					placeholder={t.rateExample}
					value={raw('interestRate') ?? ''}
					error={errors.interestRate}
				/>
				<TextField
					id={`${id}-interestValidFrom`}
					label={commonTexts.validFrom}
					name="interestValidFrom"
					type="date"
					value={raw('interestValidFrom') ?? today}
					error={errors.interestValidFrom}
				/>
			{/if}
		</List>
		{#if account?.interest?.dueDate}
			<p class="-mt-4 px-4 text-footnote text-muted" data-testid="next-interest">
				{t.nextCreditOn(formatDate(account.interest.dueDate))}
			</p>
		{/if}
	{/if}

	<List>
		<Toggle
			label={t.countsToNetWorth}
			name="includeInNetWorth"
			checked={account ? account.includeInNetWorth : true}
		/>
	</List>

	{#if errors._form}<p class="px-4 text-footnote text-negative" role="alert">{errors._form}</p>{/if}
</form>
