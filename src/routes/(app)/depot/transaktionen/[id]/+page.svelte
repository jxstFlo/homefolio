<script lang="ts">
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as savingsPlansTexts } from '#lib/i18n/savingsPlans/index.ts';
	import { t } from '#lib/i18n/trades/index.ts';
	import { enhance } from '$app/forms';
	import ActionSheet from '#lib/components/ui/ActionSheet.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import Picker from '#lib/components/ui/Picker.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { formSubmit } from '#lib/ui/forms.ts';
	import {
		completeTradeAmounts,
		editedTradeAmounts,
		tradeConflict,
		type TradeConflict
	} from '#lib/domain/portfolio.ts';
	import {
		formatCents,
		formatPrice,
		formatQuantity,
		parseCents,
		parsePrice,
		parseQuantity,
		quantityInput
	} from '#lib/money/index.ts';
	import { tick } from 'svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const trade = $derived(data.trade);
	const raw = (key: string): string | undefined => {
		const entry = form?.values?.[key as keyof typeof form.values];
		return typeof entry === 'string' ? entry : undefined;
	};
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const formId = $props.id();
	let conflict = $state<TradeConflict | null>(null);
	const submit = formSubmit({
		// quantity, price and total contradict each other: ask before anything is saved
		before: ({ action }) => {
			if (action.search !== '?/save') return;
			conflict = findConflict();
			return conflict === null;
		}
	});
	let deleteForm: HTMLFormElement;
	let confirmDelete = $state(false);
	const money = (value: number | null | undefined) =>
		value ? formatCents(value as never, { symbol: false }) : '';

	/* svelte-ignore state_referenced_locally */
	let type = $state(raw('type') ?? trade?.type ?? 'buy');
	/* svelte-ignore state_referenced_locally */
	let quantity = $state(
		raw('quantity') ?? (trade?.quantity != null ? quantityInput(trade.quantity) : '')
	);
	/* svelte-ignore state_referenced_locally */
	let accountId = $state(
		raw('accountId') ??
			trade?.accountId ??
			data.depots.find((d) => d.id === data.presetAccountId)?.id ??
			// a coin opened from its page: start in a wallet
			(data.securities.find((s) => s.id === data.presetSecurityId)?.crypto
				? data.depots.find((d) => d.wallet)?.id
				: undefined) ??
			data.depots[0]?.id ??
			''
	);
	/* svelte-ignore state_referenced_locally */
	let securityId = $state(raw('securityId') ?? trade?.securityId ?? data.presetSecurityId ?? '');
	const wallet = $derived(data.depots.find((d) => d.id === accountId)?.wallet ?? false);
	const security = $derived(data.securities.find((s) => s.id === securityId));
	const isTransferLeg = $derived(!!trade?.transferId);
	/* svelte-ignore state_referenced_locally */
	let price = $state(raw('price') ?? (trade?.price != null ? formatPrice(trade.price, null) : ''));
	/* svelte-ignore state_referenced_locally */
	let amount = $state(
		raw('amount') ?? (trade && trade.type !== 'split' ? money(trade.amountCents) : '')
	);

	const withQuantity = $derived(['buy', 'sell', 'transfer_in', 'transfer_out'].includes(type));
	/** A wallet pays its fees in coins (network fee). */
	const coinFee = $derived(wallet && type === 'fee');
	const withAmountOnly = $derived(['dividend', 'fee', 'tax'].includes(type) && !coinFee);
	const withCash = $derived(['buy', 'sell', 'dividend', 'fee', 'tax'].includes(type) && !coinFee);
	const typeOptions = $derived([
		...(wallet ? data.walletTypes : data.types),
		...(trade ? [] : [{ value: 'transfer', label: t.toOther }])
	]);
	// a type that the wallet does not know (e.g. "Dividende") falls back to "Kauf"
	$effect(() => {
		if (!typeOptions.some((option) => option.value === type)) type = 'buy';
	});
	const targetOptions = $derived(
		data.depots.filter((d) => d.id !== accountId).map((d) => ({ value: d.id, label: d.name }))
	);
	const unitLabel = $derived(security?.crypto ? t.quantity : t.units);
	const decimalsHint = $derived(security ? t.upToDecimals(security.decimals) : undefined);
	const decimals = $derived(security?.decimals ?? 6);
	const typed = $derived.by(() => {
		const values = {
			quantity: quantity.trim() ? parseQuantity(quantity) : null,
			price: price.trim() ? parsePrice(price) : null,
			amountCents: amount.trim() ? parseCents(amount) : null
		};
		// an edited transaction: the value that no longer fits is calculated anew on saving
		return trade && trade.type === type
			? editedTradeAmounts(trade, values, trade.savingsPlanId !== null)
			: values;
	});

	function findConflict(): TradeConflict | null {
		if (!withQuantity || isTransferLeg) return null;
		// an old transaction keeps its values as long as nobody touches them
		const { quantity: q, price: p, amountCents: a } = typed;
		if (trade && q === trade.quantity && p === trade.price && a === trade.amountCents) return null;
		return tradeConflict(typed, decimals);
	}

	/** The answer to the question fills in the value that was wrong and saves. */
	async function resolve(change: () => void) {
		change();
		await tick();
		(document.getElementById(formId) as HTMLFormElement).requestSubmit();
	}

	const answers = $derived.by(() => {
		if (!conflict) return [];
		const { amountCents, price: fitting, quantity: units } = conflict;
		const list = [
			{
				label: t.changeAmount(formatCents(amountCents)),
				run: () => resolve(() => (amount = formatCents(amountCents, { symbol: false })))
			}
		];
		if (fitting !== null)
			list.push({
				label: t.changePrice(formatPrice(fitting)),
				run: () => resolve(() => (price = formatPrice(fitting, null)))
			});
		if (units !== null)
			list.push({
				label: (security?.crypto ? t.changeQuantity : t.changeUnits)(formatQuantity(units)),
				run: () => resolve(() => (quantity = quantityInput(units)))
			});
		return list;
	});

	// Live hint: what the third value will be.
	const preview = $derived.by(() => {
		if (!withQuantity) return null;
		const { quantity: q, price: p, amountCents: a } = typed;
		if ([q, p, a].filter((v) => v !== null).length !== 2) return null;
		let complete: ReturnType<typeof completeTradeAmounts>;
		try {
			complete = completeTradeAmounts(typed, decimals);
		} catch {
			return null; // values far out of range – the server explains it on save
		}
		if (!complete) return null;
		if (q === null)
			return (security?.crypto ? t.gives : t.givesUnits)(formatQuantity(complete.quantity));
		if (p === null) return t.givesPrice(formatPrice(complete.price));
		return t.gives(formatCents(complete.amountCents));
	});

	const depotOptions = $derived(data.depots.map((d) => ({ value: d.id, label: d.name })));
	const securityOptions = $derived(data.securities.map((s) => ({ value: s.id, label: s.name })));
	const cashOptions = $derived(data.cashAccounts.map((a) => ({ value: a.id, label: a.name })));
</script>

<Screen
	title={trade ? t.one : t.new}
	back={{ href: '/depot/transaktionen', label: commonTexts.trades }}
	large={false}
	menu={trade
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
		<List>
			<Picker
				label={commonTexts.kind}
				name="type"
				options={typeOptions}
				bind:value={type}
				testid="trade-type"
			/>
			<TextField
				id={`${formId}-date`}
				label={commonTexts.date}
				name="date"
				type="date"
				value={raw('date') ?? trade?.date ?? data.today}
				required
				error={errors.date}
			/>
			<Picker
				label={type === 'transfer'
					? commonTexts.from
					: wallet
						? t.wallet
						: navigationTexts.portfolio}
				name="accountId"
				options={depotOptions}
				bind:value={accountId}
				error={errors.accountId}
			/>
			{#if type === 'transfer'}
				<Picker
					label={t.to}
					name="toAccountId"
					options={targetOptions}
					value={raw('toAccountId') ?? ''}
					placeholder={t.chooseTarget}
					error={errors.toAccountId}
				/>
			{/if}
			{#key (type === 'fee' && !coinFee) || type === 'tax'}
				<Picker
					label={wallet ? t.coin : commonTexts.security}
					name="securityId"
					options={securityOptions}
					bind:value={securityId}
					noneLabel={(type === 'fee' && !coinFee) || type === 'tax' ? t.noSecurity : undefined}
					error={errors.securityId}
					testid="trade-security"
				/>
			{/key}
		</List>

		{#if isTransferLeg}
			<p class="px-4 text-footnote text-muted">
				{t.transferHint}
			</p>
		{/if}

		{#if type === 'transfer' || coinFee}
			<List footer={type === 'transfer' ? t.moveHint : t.networkFeeHint}>
				<TextField
					id="quantity"
					label={type === 'transfer' ? unitLabel : t.feeInCoins}
					name="quantity"
					amount
					placeholder={formsTexts.egCoinFee}
					bind:value={quantity}
					hint={decimalsHint}
					error={errors.quantity}
				/>
			</List>
		{/if}

		{#if withQuantity}
			<div>
				<List
					header={security?.crypto ? t.quantityPriceAmount : t.unitsPriceAmount}
					footer={t.twoFields}
				>
					<TextField
						id="quantity"
						label={unitLabel}
						name="quantity"
						amount
						placeholder={formsTexts.egUnits}
						bind:value={quantity}
						hint={security?.crypto ? decimalsHint : undefined}
						error={errors.quantity}
					/>
					<TextField
						id="price"
						label={t.priceEuro}
						name="price"
						amount
						suffix="€"
						placeholder={formsTexts.egPrice}
						bind:value={price}
						error={errors.price}
					/>
					<TextField
						id="amount"
						label={t.amountEuro}
						name="amount"
						amount
						suffix="€"
						placeholder={formsTexts.egAmount}
						bind:value={amount}
						error={errors.amount}
					/>
				</List>
				{#if preview && !errors.quantity && !errors.price && !errors.amount}
					<p
						class="amount px-4 pt-2 text-subhead font-semibold text-accent"
						data-testid="trade-preview"
					>
						{preview}
					</p>
				{/if}
			</div>
		{:else if withAmountOnly}
			<List>
				<TextField
					id="amount"
					label={type === 'dividend' ? t.beforeTaxes : commonTexts.amount}
					name="amount"
					amount
					suffix="€"
					placeholder={formsTexts.zero}
					bind:value={amount}
					error={errors.amount}
				/>
			</List>
		{:else}
			<List>
				<TextField
					id="splitRatio"
					label={t.ratio}
					name="splitRatio"
					placeholder="4:1"
					value={raw('splitRatio') ?? trade?.splitRatio ?? ''}
					error={errors.splitRatio}
					hint={t.ratioHint}
				/>
			</List>
		{/if}

		{#if type !== 'split' && type !== 'fee' && type !== 'tax' && type !== 'transfer'}
			<List>
				<TextField
					id="fees"
					label={commonTexts.fees}
					name="fees"
					amount
					suffix="€"
					placeholder={formsTexts.zero}
					value={raw('fees') ?? money(trade?.feesCents)}
					error={errors.fees}
				/>
				{#if type === 'sell' || type === 'dividend'}
					<TextField
						id="taxes"
						label={navigationTexts.taxes}
						name="taxes"
						amount
						suffix="€"
						placeholder={formsTexts.zero}
						value={raw('taxes') ?? money(trade?.taxesCents)}
						error={errors.taxes}
					/>
				{/if}
			</List>
		{/if}

		{#if withCash}
			<List footer={t.counterHint}>
				<Picker
					label={t.counterAccount}
					name="cashAccountId"
					options={cashOptions}
					value={raw('cashAccountId') ?? trade?.cashAccountId ?? ''}
					noneLabel={savingsPlansTexts.noCounter}
					error={errors.cashAccountId}
				/>
			</List>
		{/if}

		<List>
			<TextField
				id="note"
				label={commonTexts.note}
				name="note"
				value={raw('note') ?? trade?.note ?? ''}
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

{#if conflict}
	<ActionSheet
		title={t.whichWrong}
		message={t.conflict(
			quantity.trim(),
			price.trim(),
			formatCents(conflict.amountCents),
			amount.trim()
		)}
		nested
		actions={answers}
		onclose={() => (conflict = null)}
	/>
{/if}
