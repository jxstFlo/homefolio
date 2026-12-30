<script lang="ts">
	import { numberError } from '#lib/number-errors.ts';
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t } from '#lib/i18n/saleCalculator/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { addDays, addMonths, formatDate } from '#lib/dates.ts';
	import { previewSale } from '#lib/domain/tax-lots.ts';
	import { exemptPercent, PRIVATE_SALE_LIMIT, TAX_CLASS_LABELS } from '#lib/domain/tax-rules.ts';
	import {
		cents,
		formatCents,
		formatPrice,
		formatQuantity,
		negateCents,
		parseCents,
		parsePrice,
		parseQuantity,
		quantityInput,
		subCents,
		valueCents,
		ZERO_CENTS
	} from '#lib/money/index.ts';
	import Amount from '#lib/components/ui/Amount.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Picker from '#lib/components/ui/Picker.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const formId = $props.id();

	type Position = (typeof data.positions)[number];
	const keyOf = (position: Position) => `${position.securityId}|${position.accountId}`;
	const lastPrice = (position: Position | undefined) =>
		position?.price ? formatPrice(position.price, null) : '';
	/* svelte-ignore state_referenced_locally */
	const first = data.positions.find((p) => p.securityId === data.wanted) ?? data.positions[0];

	let key = $state(first ? keyOf(first) : '');
	const position = $derived(data.positions.find((p) => keyOf(p) === key));
	let quantityText = $state(first ? quantityInput(first.quantity) : '');
	let priceText = $state(lastPrice(first));
	let fees = $state('');

	/** Another security: everything held at the latest price, like the first one. */
	function choose(next: string) {
		const target = data.positions.find((p) => keyOf(p) === next);
		quantityText = target ? quantityInput(target.quantity) : '';
		priceText = lastPrice(target);
	}

	const quantity = $derived(position ? parseQuantity(quantityText, 18) : null);
	const price = $derived(parsePrice(priceText));
	const feesCents = $derived(fees.trim() === '' ? ZERO_CENTS : parseCents(fees));
	const quantityError = $derived(
		!position || quantityText.trim() === ''
			? null
			: quantity === null || quantity <= 0n
				? numberError(quantityText, formsTexts.quantity)
				: quantity > position.quantity
					? t.onlyHave(formatQuantity(position.quantity))
					: null
	);
	const priceError = $derived(
		priceText.trim() !== '' && (price === null || price <= 0n)
			? numberError(priceText, formsTexts.price)
			: null
	);
	const feesError = $derived(feesCents === null || feesCents < 0 ? t.amountNeeded : null);

	const result = $derived.by(() => {
		if (!position || quantity === null || price === null || feesCents === null) return null;
		if (quantity <= 0n || price <= 0n || feesCents < 0 || quantity > position.quantity) return null;
		const grossCents = valueCents(quantity, price);
		return {
			grossCents,
			...previewSale({
				lots: position.lots,
				accountId: position.accountId,
				taxClass: position.taxClass,
				date: data.today,
				quantity,
				grossCents,
				feesCents,
				context: position.context
			})
		};
	});
	const heading = $derived(
		!result?.privateSale
			? t.leftAfterTax
			: result.privateSale.withinYearCents > 0
				? t.beforeTax
				: t.leftTaxFree
	);
	const exempt = $derived(
		result ? subCents(result.sale.gainCents, result.taxableGainCents) : ZERO_CENTS
	);
	/** Losses from before that reduce the taxable gain. */
	const offset = $derived(
		result?.tax
			? cents(
					result.taxableGainCents - (result.tax.after.incomeCents - result.tax.before.incomeCents)
				)
			: ZERO_CENTS
	);
	const unknownDate = $derived(result?.sale.parts.some((part) => !part.acquiredKnown) ?? false);
	/** Crypto: when the next units become tax-free. */
	const nextFree = $derived.by(() => {
		if (!result?.privateSale) return null;
		const waiting = result.sale.parts
			.map((part) => addMonths(part.acquired, 12))
			.filter((date) => date >= data.today)
			.sort();
		return waiting.length > 0 ? addDays(waiting[waiting.length - 1], 1) : null;
	});
</script>

<Screen
	title={commonTexts.saleCalculator}
	back={{ href: '/depot', label: navigationTexts.portfolio }}
	privacy
>
	{#if !position}
		<EmptyState icon="scale" title={t.empty} text={t.emptyHint} />
	{:else}
		<section class="mb-8 px-1" aria-live="polite">
			<p class="-mt-2 mb-3 text-subhead text-muted">
				{heading}
			</p>
			<HeroAmount cents={result?.netCents ?? ZERO_CENTS} testid="sale-net" />
		</section>

		<div class="space-y-8">
			<List footer={t.onlyCalculation}>
				<Picker
					label={commonTexts.security}
					options={data.positions.map((p) => ({
						value: keyOf(p),
						label: p.name,
						detail: t.accountUnits(p.accountName, formatQuantity(p.quantity))
					}))}
					bind:value={key}
					onchange={choose}
				/>
				<TextField
					id={`${formId}-quantity`}
					label={t.units}
					amount
					bind:value={quantityText}
					error={quantityError}
					hint={quantity === position.quantity
						? t.thatIsAll
						: t.youHave(formatQuantity(position.quantity))}
				/>
				<TextField
					id={`${formId}-price`}
					label={commonTexts.price}
					amount
					suffix="€"
					bind:value={priceText}
					error={priceError}
					hint={position.priceDate ? t.lastPriceOf(formatDate(position.priceDate)) : t.noPrice}
				/>
				<TextField
					id={`${formId}-fees`}
					label={commonTexts.fees}
					amount
					suffix="€"
					placeholder={formsTexts.zero}
					bind:value={fees}
					error={feesError}
				/>
			</List>
			{#if quantity !== position.quantity}
				<Button
					variant="secondary"
					onclick={() => (quantityText = quantityInput(position.quantity))}>{t.sellAll}</Button
				>
			{/if}

			{#if result}
				<List header={t.calculation} heading="section" testid="sale-steps" footer={t.oldestFirst}>
					<ListRow title={t.saleValue}>
						{#snippet trailing()}<Amount
								cents={result.grossCents}
								class="font-semibold"
							/>{/snippet}
					</ListRow>
					<ListRow
						title={t.purchasePrice}
						subtitle={t.oldestOf(formatDate(result.sale.parts[0].acquired))}
					>
						{#snippet trailing()}<Amount cents={negateCents(result.sale.costCents)} />{/snippet}
					</ListRow>
					{#if feesCents}
						<ListRow title={commonTexts.fees}>
							{#snippet trailing()}<Amount cents={negateCents(feesCents)} />{/snippet}
						</ListRow>
					{/if}
					{#if result.sale.advanceCents > 0}
						<ListRow title={t.taxedAdvance} subtitle={t.notAgain}>
							{#snippet trailing()}<Amount
									cents={negateCents(result.sale.advanceCents)}
								/>{/snippet}
						</ListRow>
					{/if}
					<ListRow title={result.sale.gainCents < 0 ? t.loss : t.gain}>
						{#snippet trailing()}<Amount
								cents={result.sale.gainCents}
								tone="signed"
								class="font-semibold"
								testid="sale-gain"
							/>{/snippet}
					</ListRow>
				</List>

				{#if result.tax}
					<List
						header={commonTexts.tax}
						heading="section"
						testid="sale-tax"
						footer={t.estimateHint}
					>
						{#if exempt !== 0}
							<ListRow
								title={t.taxFreePart}
								subtitle={t.percentFor(
									exemptPercent(position.taxClass),
									TAX_CLASS_LABELS[position.taxClass]
								)}
							>
								{#snippet trailing()}<Amount cents={negateCents(exempt)} />{/snippet}
							</ListRow>
						{/if}
						{#if offset > 0}
							<ListRow title={t.offsetLosses}>
								{#snippet trailing()}<Amount cents={negateCents(offset)} />{/snippet}
							</ListRow>
						{/if}
						<ListRow
							title={t.fromAllowance}
							subtitle={position.context.allowanceCents > 0
								? result.tax.before.allowanceLeftCents === 0 && result.tax.allowanceUsedCents === 0
									? t.allowanceUsed
									: t.allowanceLeft(formatCents(result.tax.after.allowanceLeftCents))
								: t.noOrder}
							href={position.context.allowanceCents > 0 ? undefined : '/steuern'}
						>
							{#snippet trailing()}<Amount
									cents={negateCents(result.tax!.allowanceUsedCents)}
								/>{/snippet}
						</ListRow>
						<ListRow
							title={result.tax.taxCents < 0 ? t.taxBack : commonTexts.tax}
							subtitle={result.tax.taxCents < 0 ? t.taxBackHint : undefined}
						>
							{#snippet trailing()}<Amount
									cents={cents(Math.abs(result.tax!.taxCents))}
									class="font-semibold"
									testid="sale-tax-amount"
								/>{/snippet}
						</ListRow>
					</List>
				{:else if result.privateSale}
					<List
						header={commonTexts.tax}
						heading="section"
						testid="sale-private"
						footer={t.privateHint(formatCents(PRIVATE_SALE_LIMIT))}
					>
						<ListRow title={t.taxFree} subtitle={t.heldLonger}>
							{#snippet trailing()}<Amount
									cents={result.privateSale!.taxFreeCents}
									class="font-semibold"
								/>{/snippet}
						</ListRow>
						<ListRow
							title={t.withinYear}
							subtitle={nextFree ? t.allTaxFreeFrom(formatDate(nextFree)) : undefined}
						>
							{#snippet trailing()}<Amount
									cents={result.privateSale!.withinYearCents}
									class="font-semibold"
								/>{/snippet}
						</ListRow>
					</List>
				{/if}

				{#if !position.taxClassSure || unknownDate || position.missingYears.length > 0}
					<List header={t.imprecise} heading="section" testid="sale-hints">
						{#if !position.taxClassSure}
							<ListRow
								href={`/depot/wertpapiere/${position.securityId}`}
								title={t.classGuessed(TAX_CLASS_LABELS[position.taxClass])}
								subtitle={t.classHint}
							/>
						{/if}
						{#if unknownDate}
							<ListRow title={t.dateUnknown} subtitle={t.dateHint} />
						{/if}
						{#if position.missingYears.length > 0}
							<ListRow
								href={`/steuern/vorabpauschale?jahr=${position.missingYears[0]}`}
								title={t.advanceMissing(position.missingYears.join(', '))}
								subtitle={t.advanceMissingHint}
							/>
						{/if}
					</List>
				{/if}
			{/if}
		</div>
	{/if}
</Screen>
