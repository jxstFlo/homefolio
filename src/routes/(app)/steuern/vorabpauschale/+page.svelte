<script lang="ts">
	import { formatDate } from '#lib/dates.ts';
	import { exemptPercent, TAX_CLASS_LABELS } from '#lib/domain/tax-rules.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t } from '#lib/i18n/taxes/index.ts';
	import {
		formatCents,
		formatPercentBp,
		formatQuantity,
		units,
		valueCents,
		type Price
	} from '#lib/money/index.ts';
	import Amount from '#lib/components/ui/Amount.svelte';
	import AmountText from '#lib/components/ui/AmountText.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import PeriodNav from '#lib/components/ui/PeriodNav.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { depotStatus } from '#lib/ui/tax-text.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const preview = $derived(data.preview);
	const step = (year: number) => ({
		href: `/steuern/vorabpauschale?jahr=${year}`,
		label: t.year(year)
	});
	const rateNote = $derived(
		preview.baseRate.source === 'published'
			? t.advance.ratePublished
			: preview.baseRate.source === 'own'
				? t.advance.rateOwn
				: t.advance.rateEstimated(preview.baseRate.ofYear)
	);

	/** Tax rate with Soli and church tax, rounded. */
	const TAX_RATE_BP = { 0: 2638, 8: 2782, 9: 2799 } as const;

	type Position = (typeof preview.depots)[number]['positions'][number];
	function details(position: Position): string {
		const percent = exemptPercent(position.taxClass);
		const label = TAX_CLASS_LABELS[position.taxClass];
		return percent ? t.advance.partTaxFree(label, percent) : label;
	}
	const perUnit = (price: Price) => formatCents(valueCents(units(1), price));
	function prices({ quantity, startPrice, endPrice }: Position): string {
		if (startPrice === null) return t.advance.startMissing(preview.year);
		if (endPrice === null) return t.advance.endMissing(preview.year);
		return t.advance.prices(formatQuantity(quantity), perUnit(startPrice), perUnit(endPrice));
	}
</script>

<Screen title={t.advance.title} back={{ href: '/steuern', label: navigationTexts.taxes }} privacy>
	<div class="mb-6">
		<PeriodNav
			title={String(preview.year)}
			label={t.chooseYear}
			testid="advance-year"
			previous={preview.year > data.firstYear ? step(preview.year - 1) : undefined}
			next={preview.year < data.lastYear ? step(preview.year + 1) : undefined}
		/>
	</div>

	{#if preview.depots.length === 0}
		<EmptyState icon="percent" title={t.advance.empty} text={t.advance.emptyText} />
	{:else}
		<div class="mb-10 px-1">
			<p class="mb-3 text-subhead text-muted">
				{(data.open ? t.advance.due : t.advance.collected)(formatDate(preview.dueDate))}
			</p>
			<HeroAmount cents={preview.taxCents} testid="advance-tax" />
			{#if preview.running}
				<p class="mt-3 text-subhead text-muted">
					{t.advance.running}
				</p>
			{/if}
		</div>

		<div class="space-y-8">
			{#each preview.depots as depot (depot.accountId)}
				<List header={depot.accountName} heading="section" testid="advance-depot">
					{#each depot.positions as position (position.securityId)}
						<ListRow
							href={`/depot/wertpapiere/${position.securityId}`}
							label={t.advance.position(
								position.name,
								position.amountCents === null
									? t.advance.unknown
									: formatCents(position.amountCents)
							)}
						>
							<span class="flex items-baseline justify-between gap-3">
								<span class="line-clamp-2 min-w-0 text-body break-words">{position.name}</span>
								{#if position.amountCents !== null}<Amount
										cents={position.amountCents}
										class="shrink-0 font-semibold"
									/>{/if}
							</span>
							<span class="block text-subhead text-muted"
								><AmountText text={details(position)} /></span
							>
							<span
								class={[
									'block text-subhead',
									position.amountCents === null ? 'text-warning' : 'text-muted'
								]}><AmountText text={prices(position)} /></span
							>
						</ListRow>
					{/each}
					<ListRow title={t.advance.taxable}>
						{#snippet trailing()}<Amount
								cents={depot.taxableCents}
								class="font-semibold"
							/>{/snippet}
					</ListRow>
					<ListRow
						title={t.advance.fromAllowance(preview.year + 1)}
						subtitle={depot.allowanceCents > 0
							? t.advance.allowanceIs(formatCents(depot.allowanceCents))
							: t.advance.noAllowance}
						href={depot.bankId
							? `/steuern/freistellung/${depot.bankId}/${preview.year + 1}`
							: undefined}
						sheet
					>
						{#snippet trailing()}<Amount
								cents={depot.allowanceUsedCents}
								class="font-semibold"
							/>{/snippet}
					</ListRow>
					<ListRow title={t.taxEstimated} subtitle={depotStatus(depot, data.open)}>
						{#snippet trailing()}<Amount cents={depot.taxCents} class="font-semibold" />{/snippet}
					</ListRow>
				</List>
			{/each}

			<List header={t.advance.howTitle} heading="section" footer={t.advance.how}>
				<ListRow title={t.baseRate(preview.year)} subtitle={rateNote}>
					{#snippet trailing()}{formatPercentBp(preview.baseRate.rateBp)}{/snippet}
				</ListRow>
				<ListRow
					title={t.advance.taxRate}
					subtitle={data.churchRate
						? t.advance.withSoliAndChurch(data.churchRate)
						: t.advance.withSoli}
				>
					{#snippet trailing()}{formatPercentBp(TAX_RATE_BP[data.churchRate])}{/snippet}
				</ListRow>
			</List>
		</div>
	{/if}
</Screen>
