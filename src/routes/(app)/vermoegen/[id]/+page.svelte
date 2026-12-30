<script lang="ts">
	import { enhance } from '$app/forms';
	import { afterNavigate, refreshAll } from '$app/navigation';
	import HistoryChart from '#lib/components/HistoryChart.svelte';
	import Amount from '#lib/components/ui/Amount.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import Sheet from '#lib/components/ui/Sheet.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { heroChart } from '#lib/charts.ts';
	import { formatDate } from '#lib/dates.ts';
	import {
		absCents,
		cents,
		formatCents,
		formatPercentBp,
		formatPrice,
		ZERO_CENTS
	} from '#lib/money/index.ts';
	import { formatFineness } from '#lib/domain/asset-price.ts';
	import { t } from '#lib/i18n/assets/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as securityTexts } from '#lib/i18n/securities/index.ts';
	import { t as uiTexts } from '#lib/i18n/ui/index.ts';
	import { postAction } from '#lib/ui/actions.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const account = $derived(data.account);
	// A loan is shown as positive "remaining debt".
	const shown = (value: number) => cents(account.isLoan ? -value || 0 : value);
	const label = $derived(account.isLoan ? t.debt : t.value);
	const submit = formSubmit();
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const link = $derived(data.priceLink);
	let addOpen = $state(false);
	let priceOpen = $state(false);

	/** Sheet for a purchase or sale; `id` = correct an entry. */
	interface QuantityEntry {
		id: string;
		kind: 'buy' | 'sell';
		date: string;
		quantity: string;
		unit: string;
		note: string;
	}
	let entry = $state<QuantityEntry | null>(null);
	/** Messages from before the sheet was opened belong to another entry. */
	let formBefore = $state.raw<PageProps['form']>(null);
	const quantityErrors = $derived(form?.values?.kind && form !== formBefore ? errors : {});
	const openEntry = (value: QuantityEntry) => {
		formBefore = form;
		entry = value;
	};
	const newEntry = (date = data.today, kind: 'buy' | 'sell' = 'buy') =>
		openEntry({ id: '', kind, date, quantity: '', unit: link?.unit ?? '', note: '' });

	// The sheets live on this page: saved (redirect to "?ok") → close them.
	afterNavigate(() => {
		entry = null;
		addOpen = false;
		priceOpen = false;
	});

	$effect(() => {
		// the sheet for a purchase stays open by itself and shows its own errors
		if (form?.values?.kind) return;
		if (errors.price) priceOpen = true;
		else if (errors.value || errors.date) addOpen = true;
	});

	async function remove(id: string) {
		const ok = await postAction('?/delete', { id });
		await refreshAll();
		toast(ok ? t.entryDeleted : commonTexts.notWorked, { kind: ok ? 'ok' : 'error' });
	}

	async function removeQuantity(id: string) {
		const ok = await postAction('?/deleteQuantity', { id });
		await refreshAll();
		toast(ok ? t.entryDeleted : t.quantityNeededLater, {
			kind: ok ? 'ok' : 'error'
		});
	}
</script>

<Screen
	title={account.name}
	back={{ href: '/vermoegen', label: t.back }}
	privacy
	add={{
		label: account.isLoan ? t.updateDebt : t.updateValue,
		icon: 'pencil',
		onclick: () => (addOpen = true)
	}}
	menu={[
		{ label: t.edit, icon: 'pencil', href: `/konten/${account.id}/bearbeiten`, sheet: true },
		...(link
			? [
					{
						label: t.purchaseOrSale,
						icon: 'plus' as const,
						run: () => void newEntry()
					},
					{ label: t.enterPrice, icon: 'trending' as const, run: () => (priceOpen = true) }
				]
			: [])
	]}
>
	<section class="mb-10" aria-label={t.currentState}>
		<div class="px-1">
			<p class="-mt-2 mb-3 text-subhead text-muted">
				{account.isLoan ? t.loanNow : t.assetNow}
			</p>
			<HeroAmount cents={shown(account.valueCents)} testid="asset-value" />
			{#if link}
				<p class="mt-1 text-footnote text-muted" data-testid="asset-basis">
					{#if link.basis === 'manual'}
						{t.ownValueToday}
					{:else if link.price}
						{t.followsPrice(link.source, formatDate(link.price.date))}
					{:else if link.fetchEnabled}
						{t.noPriceYet}
					{:else}
						{t.priceFetchOff}
					{/if}
				</p>
			{/if}
		</div>
		{#if data.history.length > 1}
			<HistoryChart
				points={data.history}
				today={data.today}
				build={(visible) =>
					heroChart(
						visible.map((point) => ({ ...point, valueCents: shown(point.valueCents) })),
						{ name: label }
					)}
				{label}
				height="13rem"
			/>
		{/if}
	</section>

	{#if link}
		<div class="mb-10">
			<List header={t.priceLink} heading="section" testid="price-link">
				<ListRow title={t.priceSource}>
					{#snippet trailing()}<span class="text-muted">{link.source}</span>{/snippet}
				</ListRow>
				<ListRow title={t.quantity}>
					{#snippet trailing()}<span class="amount text-muted">{link.amount}</span>{/snippet}
				</ListRow>
				{#if link.fineness !== null}
					<ListRow title={t.fineness}>
						{#snippet trailing()}<span class="text-muted">{formatFineness(link.fineness)} ‰</span
							>{/snippet}
					</ListRow>
				{/if}
				{#if link.premiumBp !== 0}
					<ListRow title={link.premiumBp > 0 ? t.premium : t.discount}>
						{#snippet trailing()}<span class="text-muted tabular-nums"
								>{formatPercentBp(link.premiumBp, { signed: true })}</span
							>{/snippet}
					</ListRow>
				{/if}
				{#if link.price}
					<ListRow title={t.pricePer(link.priceUnit)} subtitle={formatDate(link.price.date)}>
						{#snippet trailing()}<span class="text-muted" data-testid="link-price"
								>{formatPrice(link.price!.priceEur)}</span
							>{/snippet}
					</ListRow>
				{/if}
			</List>
		</div>

		<div class="mb-10">
			<List
				header={t.quantity}
				heading="section"
				footer={t.quantityHint(account.name)}
				testid="quantity-changes"
			>
				{#each link.openPayments as payment (payment)}
					<ListRow
						title={payment.amountCents < 0 ? t.saleWithoutQuantity : t.purchaseWithoutQuantity}
						subtitle={t.transferOn(formatDate(payment.date))}
						chevron
						onclick={() => newEntry(payment.date, payment.amountCents < 0 ? 'sell' : 'buy')}
						testid="quantity-missing"
					>
						{#snippet trailing()}<Amount cents={absCents(cents(payment.amountCents))} />{/snippet}
					</ListRow>
				{/each}
				{#each link.changes as change (change.id)}
					<ListRow
						title={formatDate(change.date)}
						subtitle={[change.sold ? commonTexts.sale : t.purchase, change.note]
							.filter(Boolean)
							.join(' · ')}
						onclick={() =>
							openEntry({
								id: change.id,
								kind: change.sold ? 'sell' : 'buy',
								date: change.date,
								quantity: change.quantity,
								unit: change.unit,
								note: change.note ?? ''
							})}
						actions={[
							{
								label: commonTexts.delete,
								icon: 'trash',
								tone: 'destructive',
								run: () => removeQuantity(change.id)
							}
						]}
					>
						{#snippet trailing()}<span class="amount font-semibold">{change.amount}</span>{/snippet}
					</ListRow>
				{/each}
				<ListRow
					title={formatDate(account.openingDate)}
					subtitle={t.atStart}
					dimmed={link.changes.length > 0}
				>
					{#snippet trailing()}<span class="amount">{link.startAmount}</span>{/snippet}
				</ListRow>
				<ListRow onclick={() => newEntry()} testid="add-quantity">
					<span class="text-accent">{t.enterPurchaseOrSale}</span>
				</ListRow>
			</List>
		</div>
	{/if}

	<List
		header={link ? t.ownValues : t.history}
		heading="section"
		footer={data.valuations.length > 0 ? securityTexts.swipeHint : undefined}
		testid="valuations"
	>
		{#each data.valuations as valuation (valuation.id)}
			<ListRow
				title={formatDate(valuation.date)}
				subtitle={valuation.note ?? undefined}
				actions={[
					{
						label: commonTexts.delete,
						icon: 'trash',
						tone: 'destructive',
						run: () => remove(valuation.id)
					}
				]}
			>
				{#snippet trailing()}<Amount
						cents={shown(valuation.valueCents)}
						class="font-semibold"
					/>{/snippet}
			</ListRow>
		{/each}
		{#if !link}
			<ListRow title={formatDate(account.openingDate)} subtitle={t.startValue} dimmed>
				{#snippet trailing()}<Amount cents={shown(account.openingBalanceCents)} />{/snippet}
			</ListRow>
		{:else if data.valuations.length === 0}
			<ListRow title={t.noneYet} subtitle={t.followsDaily} dimmed />
		{/if}
	</List>
</Screen>

{#if addOpen}
	<Sheet
		title={account.isLoan ? t.updateDebt : t.updateValue}
		formSheet
		onclose={() => (addOpen = false)}
	>
		<p class="mb-4 px-1 text-callout text-muted">
			{account.isLoan ? t.debtHint : link ? t.valueLinkedHint : t.valueHint}
		</p>
		<form id="valuation-form" method="POST" action="?/add" use:enhance={submit}>
			<List>
				<TextField
					id="date"
					label={commonTexts.date}
					name="date"
					type="date"
					value={data.today}
					required
					error={errors.date}
				/>
				<TextField
					id="value"
					{label}
					name="value"
					amount
					suffix="€"
					placeholder={formatCents(ZERO_CENTS, { symbol: false })}
					required
					error={errors.value}
				/>
				<TextField id="note" label={commonTexts.note} name="note" placeholder={uiTexts.optional} />
			</List>
		</form>
		{#snippet footer()}<Button type="submit" form="valuation-form">{commonTexts.save}</Button
			>{/snippet}
	</Sheet>
{/if}

{#if entry && link}
	<Sheet
		title={entry.id ? t.changeEntry : t.purchaseOrSale}
		formSheet
		onclose={() => (entry = null)}
	>
		<form
			id="quantity-form"
			method="POST"
			action="?/quantity"
			class="space-y-6"
			use:enhance={submit}
		>
			<input type="hidden" name="id" value={entry.id} />
			<Segmented
				label={commonTexts.kind}
				name="kind"
				options={[
					{ value: 'buy', label: t.purchase },
					{ value: 'sell', label: commonTexts.sale }
				]}
				bind:value={entry.kind}
			/>
			<List footer={t.changeOnly}>
				<TextField
					id="quantity"
					label={t.quantity}
					name="quantity"
					amount
					suffix={entry.unit}
					placeholder={t.quantityExample}
					bind:value={entry.quantity}
					required
					error={quantityErrors.quantity}
				/>
				<TextField
					id="quantity-date"
					label={commonTexts.date}
					name="date"
					type="date"
					bind:value={entry.date}
					required
					error={quantityErrors.date}
				/>
				<TextField
					id="quantity-note"
					label={commonTexts.note}
					name="note"
					placeholder={uiTexts.optional}
					bind:value={entry.note}
					error={quantityErrors.note}
				/>
			</List>
			{#if quantityErrors._form}<p class="px-4 text-footnote text-negative" role="alert">
					{quantityErrors._form}
				</p>{/if}
		</form>
		{#snippet footer()}<Button type="submit" form="quantity-form">{commonTexts.save}</Button
			>{/snippet}
	</Sheet>
{/if}

{#if priceOpen && link}
	<Sheet title={t.enterPrice} formSheet onclose={() => (priceOpen = false)}>
		<p class="mb-4 px-1 text-callout text-muted">
			{t.ownPriceHint}
			{link.currency !== 'EUR' ? t.converted(link.currency) : ''}
		</p>
		<form id="price-form" method="POST" action="?/price" use:enhance={submit}>
			<List>
				<TextField
					id="price-date"
					label={commonTexts.date}
					name="date"
					type="date"
					value={data.today}
					required
					error={errors.date}
				/>
				<TextField
					id="price"
					label={t.priceIn(link.currency, link.priceUnit)}
					name="price"
					inputmode="decimal"
					suffix={link.currency === 'EUR' ? '€' : link.currency}
					placeholder={formatCents(ZERO_CENTS, { symbol: false })}
					required
					error={errors.price}
				/>
			</List>
		</form>
		{#snippet footer()}<Button type="submit" form="price-form">{commonTexts.save}</Button>{/snippet}
	</Sheet>
{/if}
