<script lang="ts">
	import { TAX_CLASS_LABELS } from '#lib/domain/tax-rules.ts';
	import { formatDate } from '#lib/dates.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t } from '#lib/i18n/taxes/index.ts';
	import { cents, formatCents, ratioBp, type Cents } from '#lib/money/index.ts';
	import Amount from '#lib/components/ui/Amount.svelte';
	import AmountText from '#lib/components/ui/AmountText.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import PeriodNav from '#lib/components/ui/PeriodNav.svelte';
	import ProgressBar from '#lib/components/ui/ProgressBar.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { depotStatus } from '#lib/ui/tax-text.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const advance = $derived(data.advance);
	const totals = $derived(data.totals);
	const step = (year: number) => ({ href: `/steuern?jahr=${year}`, label: t.year(year) });
	/** Up to 1.000 € for one person, all banks together. */
	const tooMuch = $derived(data.allowanceSumCents > data.allowanceLimitCents);
	const sources = $derived(
		[
			{ title: commonTexts.interest, gross: totals.interestCents, tax: totals.interestTaxCents },
			{
				title: t.overview.dividends,
				gross: totals.dividendsCents,
				tax: totals.dividendsTaxCents
			},
			{ title: t.overview.sales, gross: totals.salesCents, tax: totals.salesTaxCents }
		].filter((row) => row.gross !== 0)
	);
	const nothingYet = $derived(data.banks.length === 0 && !advance.hasFunds);
	const net = (gross: Cents, tax: Cents) => formatCents(cents(gross - tax));
</script>

<Screen title={navigationTexts.taxes} back={{ href: '/mehr', label: navigationTexts.more }} privacy>
	{#if nothingYet}
		<EmptyState icon="percent" title={t.overview.empty} text={t.overview.emptyText} />
	{:else}
		{#if advance.hasFunds}
			<section class="mb-10" aria-label={t.advance.title} data-testid="advance">
				<div class="px-1">
					<p class="-mt-2 mb-3 text-subhead text-muted">
						{t.overview.advanceDue(advance.year, formatDate(advance.dueDate))}
					</p>
					<HeroAmount cents={advance.taxCents} testid="advance-tax" />
				</div>
				<List class="mt-6" label={t.overview.advancePerDepot} footer={t.overview.advanceFooter}>
					{#each advance.depots as depot (depot.id)}
						<ListRow
							href="/steuern/vorabpauschale"
							title={depot.name}
							subtitle={depotStatus(depot)}
						>
							{#snippet trailing()}<Amount cents={depot.taxCents} class="font-semibold" />{/snippet}
						</ListRow>
					{/each}
					{#if advance.missing > 0}
						<ListRow
							href="/steuern/vorabpauschale"
							title={t.overview.missingPrices(advance.missing)}
							subtitle={t.overview.missingPricesHint}
						/>
					{/if}
				</List>
			</section>
		{/if}

		<div class="mb-6">
			<PeriodNav
				title={String(data.year)}
				label={t.chooseYear}
				testid="tax-year"
				previous={data.year > data.firstYear ? step(data.year - 1) : undefined}
				next={data.year <= data.currentYear ? step(data.year + 1) : undefined}
			/>
		</div>

		<div class="space-y-8">
			{#if data.banks.length > 0}
				<List
					header={t.overview.allowances}
					heading="section"
					testid="allowances"
					footer={tooMuch
						? t.overview.allowancesTooMuch(
								formatCents(data.allowanceSumCents),
								formatCents(data.allowanceLimitCents)
							)
						: t.overview.allowancesSum(
								formatCents(data.allowanceSumCents),
								formatCents(data.allowanceLimitCents)
							)}
				>
					{#each data.banks as bank (bank.id ?? '')}
						<ListRow
							href={bank.id ? `/steuern/freistellung/${bank.id}/${data.year}` : undefined}
							sheet
						>
							<span class="flex items-baseline justify-between gap-3">
								<span class="line-clamp-2 min-w-0 text-body break-words">{bank.name}</span>
								{#if bank.allowanceCents}
									<span class="shrink-0 text-body" data-testid="allowance-left"
										><span class="amount font-semibold">{formatCents(cents(bank.leftCents))}</span>
										{t.overview.left}</span
									>
								{/if}
							</span>
							{#if bank.allowanceCents}
								<span class="mt-2 mb-1.5 block">
									<ProgressBar
										valueBp={ratioBp(cents(bank.usedCents), bank.allowanceCents)}
										level={bank.leftCents === 0 ? 'warn' : 'ok'}
										label={t.overview.allowanceOf(bank.name)}
									/>
								</span>
								<span class="block text-subhead text-muted"
									><AmountText
										text={t.overview.used(
											formatCents(cents(bank.usedCents)),
											formatCents(bank.allowanceCents)
										)}
									/></span
								>
							{:else}
								<span class="block text-subhead text-muted"
									>{bank.id ? t.overview.noAllowance : t.overview.assignBank}</span
								>
							{/if}
						</ListRow>
					{/each}
				</List>
			{/if}

			<List
				header={t.overview.income(data.year)}
				heading="section"
				testid="income"
				footer={data.interestCategory
					? t.overview.incomeFromCategory(data.interestCategory)
					: t.overview.incomeFromApp}
			>
				{#each sources as row (row.title)}
					<ListRow title={row.title} subtitle={t.overview.afterTax(net(row.gross, row.tax))}>
						{#snippet trailing()}<Amount cents={row.gross} class="font-semibold" />{/snippet}
					</ListRow>
				{/each}
				{#if totals.advanceCents > 0}
					<ListRow title={t.overview.advanceOf(data.year - 1)} subtitle={t.overview.advanceHint}>
						{#snippet trailing()}<Amount
								cents={totals.advanceCents}
								class="font-semibold"
							/>{/snippet}
					</ListRow>
				{/if}
				{#if totals.otherCents > 0}
					<ListRow title={t.overview.outside} subtitle={commonTexts.byYou}>
						{#snippet trailing()}<Amount
								cents={totals.otherCents}
								class="font-semibold"
							/>{/snippet}
					</ListRow>
				{/if}
				{#if sources.length === 0 && totals.advanceCents === 0 && totals.otherCents === 0}
					<ListRow title={t.overview.noIncome} />
				{/if}
				{#if totals.lossesCents > 0}
					<ListRow title={t.overview.losses} subtitle={t.overview.lossesHint}>
						{#snippet trailing()}<Amount
								cents={totals.lossesCents}
								class="font-semibold"
							/>{/snippet}
					</ListRow>
				{/if}
				<ListRow title={t.taxEstimated}>
					{#snippet trailing()}<Amount
							cents={totals.taxCents}
							class="font-semibold"
							testid="year-tax"
						/>{/snippet}
				</ListRow>
			</List>

			{#if data.privateSales}
				<List
					header={t.overview.privateSales}
					heading="section"
					testid="private-sales"
					footer={t.overview.privateSalesFooter}
				>
					<ListRow title={t.overview.heldLonger} subtitle={t.overview.taxFree}>
						{#snippet trailing()}<Amount
								cents={data.privateSales!.taxFreeCents}
								class="font-semibold"
							/>{/snippet}
					</ListRow>
					<ListRow title={t.overview.soldWithinYear}>
						{#snippet trailing()}<Amount
								cents={data.privateSales!.withinYearCents}
								class="font-semibold"
							/>{/snippet}
					</ListRow>
				</List>
			{/if}

			{#if data.unsure.length > 0}
				<List
					header={t.overview.check}
					heading="section"
					testid="unsure"
					footer={t.overview.checkFooter}
				>
					{#each data.unsure as item (item.id)}
						<ListRow
							href={`/depot/wertpapiere/${item.id}`}
							title={item.name}
							subtitle={t.overview.calculatedAs(TAX_CLASS_LABELS[item.taxClass])}
						/>
					{/each}
				</List>
			{/if}

			<List label={t.overview.more}>
				<ListRow href="/steuern/angaben" sheet title={commonTexts.churchTax} chevron>
					{#snippet trailing()}<span class="text-muted"
							>{data.churchRate ? t.percent(data.churchRate) : t.overview.noChurchTax}</span
						>{/snippet}
				</ListRow>
				<ListRow
					href="/depot/verkaufsrechner"
					title={commonTexts.saleCalculator}
					subtitle={t.overview.calculatorHint}
				/>
			</List>
		</div>
	{/if}
</Screen>
