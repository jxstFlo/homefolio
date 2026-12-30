<script lang="ts">
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t as insightsTexts } from '#lib/i18n/insights/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as portfolioTexts } from '#lib/i18n/portfolio/index.ts';
	import { t as accountsTexts } from '#lib/i18n/accounts/index.ts';
	import { t } from '#lib/i18n/securities/index.ts';
	import { enhance } from '$app/forms';
	import ChartKey from '#lib/components/ChartKey.svelte';
	import HistoryChart from '#lib/components/HistoryChart.svelte';
	import SecurityForm from '#lib/components/SecurityForm.svelte';
	import TradeList from '#lib/components/TradeList.svelte';
	import ActionSheet, { type Action } from '#lib/components/ui/ActionSheet.svelte';
	import Amount from '#lib/components/ui/Amount.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import Picker from '#lib/components/ui/Picker.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Sheet from '#lib/components/ui/Sheet.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { priceChart } from '#lib/charts.ts';
	import { formatDate } from '#lib/dates.ts';
	import { inRange, type HistoryRange } from '#lib/domain/networth.ts';
	import { TRADE_TYPE_LABELS } from '#lib/domain/portfolio.ts';
	import { DIMENSION_SHORT_LABELS, SOURCE_LABELS } from '#lib/domain/look-through.ts';
	import {
		cents,
		formatCents,
		formatPercentBp,
		formatPrice,
		formatQuantity
	} from '#lib/money/index.ts';
	import { postAction } from '#lib/ui/actions.ts';
	import { formSubmit, toastError, updateInPlace } from '#lib/ui/forms.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import { geoName } from '#lib/domain/geo.ts';
	import { afterNavigate, goto, refreshAll } from '$app/navigation';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const security = $derived(data.security!);
	const editId = $props.id();
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const raw = (key: string): string | undefined => {
		const entry = form?.values?.[key as keyof typeof form.values];
		return typeof entry === 'string' ? entry : undefined;
	};
	const submit = formSubmit();

	let sheet = $state<'edit' | 'price' | 'weights' | null>(null);
	let confirmDelete = $state(false);
	let fetching = $state(false);
	let loadingFunds = $state(false);
	let dimension = $state('region');
	const composition = $derived(data.composition);
	const shown = $derived(composition?.dimensions.find((d) => d.dimension === dimension));
	const hasComposition = $derived(
		composition !== null &&
			(composition.isFund || composition.dimensions.some((d) => d.source === 'manual'))
	);
	const WEIGHT_FIELDS = [
		{ name: 'regions', label: insightsTexts.regions, placeholder: t.examples.regions },
		{ name: 'countries', label: insightsTexts.countries, placeholder: t.examples.countries },
		{ name: 'sectors', label: insightsTexts.sectors, placeholder: t.examples.sectors },
		{ name: 'currencies', label: insightsTexts.currencies, placeholder: t.examples.currencies },
		{
			name: 'assetClasses',
			label: insightsTexts.assetClasses,
			placeholder: t.examples.assetClasses
		}
	];
	const sourceText = (source: keyof typeof SOURCE_LABELS | null, asOf: string | null) =>
		source === null
			? insightsTexts.noData
			: `${SOURCE_LABELS[source]}${asOf ? insightsTexts.asOfSuffix(formatDate(asOf)) : ''}`;
	let actionForm: HTMLFormElement;

	const markers = $derived(
		data.trades
			.filter((t) => t.type === 'buy' || t.type === 'sell')
			.map((t) => ({ date: t.date, label: TRADE_TYPE_LABELS[t.type], positive: t.type === 'buy' }))
	);
	let range = $state<HistoryRange>('6M');
	const visibleMarkers = $derived(inRange(markers, range, data.today));
	/** Closed positions only keep their realized gains. */
	const held = $derived(data.position && data.position.quantity > 0n ? data.position : null);
	const currencyLabel = $derived(security.currency === 'EUR' ? '€' : security.currency);

	// A save ends with a redirect to this page: the sheet closes.
	afterNavigate(() => {
		sheet = null;
	});

	// Messages from the server reopen the sheet that belongs to them.
	$effect(() => {
		if (errors.close) sheet = 'price';
		else if (WEIGHT_FIELDS.some((f) => errors[f.name]) || errors.indexKey) sheet = 'weights';
		else if (errors.name || errors.isin || errors.currency) sheet = 'edit';
		else if (errors.fetch) toast(errors.fetch, { kind: 'error' });
		else if (errors._form) toast(errors._form, { kind: 'error' });
	});

	function loadFundData() {
		loadingFunds = true;
		actionForm.action = '?/fundData';
		actionForm.requestSubmit();
	}

	async function fetchPrices() {
		fetching = true;
		actionForm.action = '?/fetch';
		actionForm.requestSubmit();
	}

	async function removePrice(date: string) {
		const ok = await postAction(`?/deletePrice`, { date });
		await refreshAll();
		toast(ok ? t.priceDeleted : commonTexts.notWorked, { kind: ok ? 'ok' : 'error' });
	}

	const menu = $derived<Action[]>([
		{ label: commonTexts.addPrice, icon: 'pencil', run: () => (sheet = 'price') },
		...(data.fetchEnabled ? [{ label: t.fetchNow, icon: 'undo' as const, run: fetchPrices }] : []),
		...(data.position?.depots.length
			? [
					{
						label: t.calculateSale,
						icon: 'scale' as const,
						run: () => void goto(`/depot/verkaufsrechner?wertpapier=${security.id}`)
					}
				]
			: []),
		{ label: t.editDetails, icon: 'settings', run: () => (sheet = 'edit') },
		{ label: t.editSplit, icon: 'pie', run: () => (sheet = 'weights') },
		{
			label: t.delete,
			icon: 'trash',
			destructive: true,
			run: () => (confirmDelete = true)
		}
	]);
</script>

<Screen
	title={security.name}
	back={{ href: '/depot', label: navigationTexts.portfolio }}
	privacy
	wide
	{menu}
	add={{
		label: commonTexts.addTrade,
		onclick: () => openSheet(`/depot/transaktionen/neu?wertpapier=${security.id}`)
	}}
>
	{#if security.isin}<p class="-mt-2 mb-4 px-1 text-subhead text-muted">{security.isin}</p>{/if}

	<section aria-label={t.valueAndPrice}>
		{#if held}
			<div class="px-1">
				<HeroAmount cents={cents(held.valueCents)} testid="position-value" />
				<p class="mt-0.5 text-callout text-muted" data-testid="position-gain">
					{#if data.prices.length > 0}
						<span
							class={[
								'font-semibold tabular-nums',
								held.gainCents < 0 ? 'text-negative' : 'text-positive'
							]}
							><span class="amount amount-lead"
								>{formatCents(cents(held.gainCents), { signed: true })}</span
							>{#if held.gainBp !== null}{` (${formatPercentBp(held.gainBp, { signed: true })})`}{/if}</span
						>
						{portfolioTexts.sincePurchase}
					{:else}
						{t.atCost}
					{/if}
				</p>
			</div>
		{/if}
		{#if data.chart.length > 0}
			<HistoryChart
				points={data.chart}
				today={data.today}
				bind:range
				build={(visible) => priceChart(visible, security.currency, visibleMarkers)}
				label={t.priceCurve(security.name)}
				height="14rem"
			/>
			<ChartKey
				items={[
					{ label: commonTexts.price, mark: 'line' },
					...(visibleMarkers.some((m) => m.positive)
						? [{ label: commonTexts.purchase, mark: 'plus' as const }]
						: []),
					...(visibleMarkers.some((m) => !m.positive)
						? [{ label: commonTexts.sale, mark: 'minus' as const }]
						: [])
				]}
			/>
		{:else}
			<p class="mt-4 rounded-xl bg-surface p-4 text-subhead text-muted">
				{t.noPriceHint}
			</p>
		{/if}
	</section>

	<div
		class="mt-10 grid grid-cols-1 items-start gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
	>
		<div class="min-w-0 space-y-10">
			{#if data.position}
				<List header={t.position} heading="section" testid="position">
					{#if held}
						{#each held.depots as depot (depot.id)}
							<ListRow title={held.depots.length > 1 ? depot.name : accountsTexts.holding}>
								{#snippet trailing()}<span class="amount"
										>{formatQuantity(depot.quantity)}{security.kind === 'crypto'
											? ''
											: t.unitsAfter}</span
									>{/snippet}
							</ListRow>
						{/each}
						<ListRow title={commonTexts.invested}>
							{#snippet trailing()}<Amount cents={cents(held.costCents)} />{/snippet}
						</ListRow>
					{/if}
					<ListRow title={portfolioTexts.realized}>
						{#snippet trailing()}<Amount
								cents={cents(data.position!.realizedCents)}
								tone="signed"
							/>{/snippet}
					</ListRow>
					<ListRow title={commonTexts.dividends}>
						{#snippet trailing()}<Amount cents={cents(data.position!.dividendsCents)} />{/snippet}
					</ListRow>
				</List>
			{/if}

			{#if data.trades.length > 0}
				<TradeList
					rows={data.trades}
					showSecurity={false}
					header={commonTexts.trades}
					heading="section"
					plain
					limit={5}
				/>
			{/if}
		</div>

		<div class="min-w-0 space-y-10">
			<List
				header={t.prices}
				heading="section"
				footer={data.prices.length > 0 ? t.swipeHint : undefined}
				testid="price-list"
			>
				<ListRow title={commonTexts.addPrice} onclick={() => (sheet = 'price')}>
					{#snippet leading()}<Icon name="plus" size={22} class="text-accent" />{/snippet}
				</ListRow>
				{#if data.fetchEnabled}
					<ListRow
						title={fetching ? t.fetching : t.fetchNow}
						onclick={fetching ? undefined : fetchPrices}
					>
						{#snippet leading()}<Icon name="undo" size={22} class="text-accent" />{/snippet}
					</ListRow>
				{/if}
				{#each data.prices.slice(0, 5) as price (price.date)}
					<ListRow
						title={formatDate(price.date)}
						subtitle={price.source === 'manual' ? t.byHand : undefined}
						actions={[
							{
								label: commonTexts.delete,
								icon: 'trash',
								tone: 'destructive',
								run: () => removePrice(price.date)
							}
						]}
					>
						{#snippet trailing()}<span class="amount"
								>{formatPrice(price.close, currencyLabel)}</span
							>{/snippet}
					</ListRow>
				{/each}
			</List>

			{#if composition && hasComposition}
				<section aria-labelledby="composition-heading" class="space-y-3" data-testid="composition">
					<h2 id="composition-heading" class="px-1 text-title2">{t.composition}</h2>
					<Segmented
						label={insightsTexts.splitChoice}
						bind:value={dimension}
						options={composition.dimensions.map((d) => ({
							value: d.dimension,
							label: DIMENSION_SHORT_LABELS[d.dimension]
						}))}
					/>
					{#if shown}
						<List footer={sourceText(shown.source, shown.asOf)} testid="composition-list">
							{#if shown.entries.length === 0}
								<ListRow title={t.noDataYet} subtitle={t.noDataHint} chevron={false} />
							{/if}
							{#each shown.entries.slice(0, 12) as entry (entry.key)}
								<ListRow title={geoName(entry.key)} chevron={false}>
									{#snippet trailing()}<span class="font-semibold tabular-nums"
											>{formatPercentBp(entry.shareBp)}</span
										>{/snippet}
								</ListRow>
							{/each}
						</List>
						{#if shown.stale}
							<p class="px-4 text-footnote text-warning" role="status">
								{t.oldData}
							</p>
						{/if}
					{/if}
					<List
						footer={composition.index
							? (composition.indexChosen ? t.indexChosen : t.indexFound)(composition.index.name)
							: composition.isFund
								? t.noIndex
								: undefined}
					>
						{#if composition.provider}
							<ListRow
								title={t.dataFrom(composition.provider.label)}
								subtitle={composition.provider.asOf
									? t.asOf(formatDate(composition.provider.asOf))
									: t.notLoaded}
								chevron={false}
							/>
							{#if composition.provider.lastError}
								<ListRow
									title={t.lastFailed}
									subtitle={composition.provider.lastError}
									chevron={false}
								/>
							{/if}
						{/if}
						{#if data.fundDataEnabled && composition.providerSupported}
							<ListRow
								title={loadingFunds ? t.loading : t.loadNow}
								onclick={loadingFunds ? undefined : loadFundData}
								chevron={false}
							/>
						{/if}
						<ListRow title={t.editSplit} onclick={() => (sheet = 'weights')} />
					</List>
					{#if composition.holdings.length > 0}
						<List header={t.largest} testid="fund-holdings">
							{#each composition.holdings as holding (holding.name)}
								<ListRow title={holding.name} chevron={false}>
									{#snippet trailing()}<span class="tabular-nums"
											>{formatPercentBp(holding.shareBp)}</span
										>{/snippet}
								</ListRow>
							{/each}
						</List>
					{/if}
				</section>
			{/if}
		</div>
	</div>

	<form
		bind:this={actionForm}
		method="POST"
		action="?/fetch"
		use:enhance={() => async (answer) => {
			const { result } = answer;
			if (result.type === 'error') toastError(result);
			else await updateInPlace(answer);
			fetching = false;
			loadingFunds = false;
		}}
		hidden
	></form>
</Screen>

{#if sheet === 'price'}
	<Sheet title={commonTexts.addPrice} formSheet onclose={() => (sheet = null)}>
		<form id="price-form" method="POST" action="?/price" use:enhance={submit}>
			<List>
				<TextField
					id="priceDate"
					label={commonTexts.date}
					name="date"
					type="date"
					value={data.today}
					required
				/>
				<TextField
					id="close"
					label={t.priceIn(security.currency)}
					name="close"
					amount
					suffix={currencyLabel}
					placeholder={formsTexts.egPrice}
					required
					error={errors.close}
				/>
			</List>
		</form>
		{#snippet footer()}<Button type="submit" form="price-form">{t.savePrice}</Button>{/snippet}
	</Sheet>
{/if}

{#if sheet === 'edit'}
	<Sheet title={t.details} formSheet size="large" onclose={() => (sheet = null)}>
		<SecurityForm id={editId} {security} kinds={data.kinds} {form} />
		{#snippet footer()}<Button type="submit" form={editId}>{commonTexts.save}</Button>{/snippet}
	</Sheet>
{/if}

{#if sheet === 'weights'}
	<Sheet title={t.split} formSheet size="large" onclose={() => (sheet = null)}>
		<form id="weights-form" method="POST" action="?/weights" use:enhance={submit}>
			<List footer={t.splitHint}>
				<Picker
					label={t.index}
					name="indexKey"
					options={[...data.indexOptions, { value: 'none', label: t.noneOwn }]}
					value={raw('indexKey') ?? data.composition?.indexKey ?? ''}
					noneLabel={data.composition?.index && !data.composition.indexChosen
						? t.automaticAs(data.composition.index.name)
						: t.automatic}
					error={errors.indexKey}
				/>
			</List>
			<List class="mt-6" header={t.ownEntries} footer={t.ownHint}>
				{#each WEIGHT_FIELDS as field (field.name)}
					<TextField
						id={field.name}
						label={field.label}
						name={field.name}
						placeholder={field.placeholder}
						value={raw(field.name) ?? data.weights[field.name] ?? ''}
						error={errors[field.name]}
					/>
				{/each}
			</List>
		</form>
		{#snippet footer()}<Button type="submit" form="weights-form">{t.saveSplit}</Button>{/snippet}
	</Sheet>
{/if}

{#if confirmDelete}
	<ActionSheet
		title={t.deleteAsk}
		message={t.deleteHint}
		actions={[
			{
				label: t.delete,
				destructive: true,
				run: () => {
					actionForm.action = '?/delete';
					actionForm.requestSubmit();
				}
			}
		]}
		onclose={() => (confirmDelete = false)}
	/>
{/if}
