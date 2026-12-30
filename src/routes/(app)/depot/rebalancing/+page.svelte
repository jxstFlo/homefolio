<script lang="ts">
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as accountsTexts } from '#lib/i18n/accounts/index.ts';
	import { t } from '#lib/i18n/rebalancing/index.ts';
	import GoalBar from '#lib/components/GoalBar.svelte';
	import Amount from '#lib/components/ui/Amount.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import AmountText from '#lib/components/ui/AmountText.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { formatDate } from '#lib/dates.ts';
	import {
		allocationStatus,
		depositToBalance,
		formatPoints,
		formatShare,
		planRebalancing,
		type PlanOrder
	} from '#lib/domain/rebalancing.ts';
	import {
		cents,
		formatCents,
		formatPercentBp,
		formatPrice,
		formatQuantity,
		parseCents
	} from '#lib/money/index.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const GOALS = '/depot/rebalancing/ziele';

	let mode = $state<'buy' | 'sell'>('buy');
	let depositText = $state('');
	const deposit = $derived(depositText.trim() === '' ? cents(0) : parseCents(depositText));
	const depositError = $derived(deposit === null || deposit < 0 ? t.amountNeeded : null);

	const byId = $derived(new Map(data.items.map((item) => [item.id, item])));
	const status = $derived(
		new Map(allocationStatus(data.items, data.toleranceBp).map((entry) => [entry.id, entry]))
	);
	const plan = $derived(
		planRebalancing(data.items, {
			depositCents: depositError ? cents(0) : deposit!,
			allowSales: mode === 'sell',
			toleranceBp: data.toleranceBp,
			minOrderCents: cents(data.minOrderCents)
		})
	);
	const balancedNow = $derived([...status.values()].every((entry) => !entry.outside));
	const fullDeposit = $derived(depositToBalance(data.items));
	const afterById = $derived(
		new Map(plan.status === 'ok' ? plan.after.map((entry) => [entry.id, entry]) : [])
	);
	const held = $derived(data.items.some((item) => item.valueCents > 0));

	function deviation(bp: number): string {
		if (Math.abs(bp) < 5) return t.onTarget;
		return (bp > 0 ? t.above : t.below)(formatPoints(bp));
	}
	function orderText(order: PlanOrder): string {
		const price = byId.get(order.id)!.price;
		if (order.quantity === null || price === null) return t.unitsOpen;
		return t.unitsAt(formatQuantity(order.quantity), formatPrice(price));
	}
	const sides = $derived(
		plan.status !== 'ok'
			? []
			: [
					{ title: t.sell, orders: plan.orders.filter((order) => order.side === 'sell') },
					{ title: t.buy, orders: plan.orders.filter((order) => order.side === 'buy') }
				].filter((side) => side.orders.length > 0)
	);
	/** One sentence about where this leads. */
	const summary = $derived.by(() => {
		if (plan.status !== 'ok') return null;
		if (plan.orders.length === 0) {
			if (depositError) return null;
			if (plan.leftoverCents > 0)
				return data.wholeUnits
					? t.tooLittle
					: t.belowMinimum(formatCents(cents(data.minOrderCents)));
			if (!held) return t.enterAmount;
			if (mode === 'buy') return balancedNow ? t.fitsEnter : t.enterFill;
			return balancedNow ? t.fits : t.notCloser;
		}
		return plan.balanced ? t.fitsAfter : t.notYet;
	});
	/** Only worth mentioning while purchases alone do not get there. */
	const showFullDeposit = $derived(
		mode === 'buy' && held && !balancedNow && plan.status === 'ok' && !plan.balanced
	);
</script>

<Screen
	title={commonTexts.rebalancing}
	back={{ href: '/depot', label: navigationTexts.portfolio }}
	privacy
	wide={data.items.length > 0}
	textButton={data.items.length > 0
		? { label: t.targets, onclick: () => openSheet(GOALS), testid: 'edit-goals' }
		: undefined}
>
	{#if !data.hasSecurities}
		<EmptyState icon="scale" title={t.noSecurities} text={t.noSecuritiesHint}>
			<Button href="/depot">{accountsTexts.toPortfolio}</Button>
		</EmptyState>
	{:else if data.items.length === 0}
		<EmptyState icon="scale" title={t.question} text={t.questionHint}>
			<Button onclick={() => openSheet(GOALS)}>{t.setTargets}</Button>
		</EmptyState>
	{:else}
		<div
			class="grid grid-cols-1 items-start gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
		>
			<div class="min-w-0 space-y-10">
				<List
					header={t.split}
					heading="section"
					testid="goal-list"
					footer={t.splitHint(formatPoints(data.toleranceBp))}
				>
					{#each data.items as item (item.id)}
						{@const now = status.get(item.id)!}
						<ListRow href={`/depot/wertpapiere/${item.id}`} chevron={false}>
							<span class="flex items-baseline justify-between gap-3">
								<span class="line-clamp-2 min-w-0 text-body break-words">{item.name}</span>
								<span class="shrink-0 text-right">
									<span class="font-semibold tabular-nums">{formatShare(now.shareBp)}</span>
								</span>
							</span>
							<span class="my-1 block">
								<GoalBar
									shareBp={now.shareBp}
									goalBp={item.targetBp}
									outside={now.outside}
									label={t.shareTarget(formatShare(now.shareBp), formatShare(item.targetBp))}
								/>
							</span>
							<span class="flex flex-wrap justify-between gap-x-3 text-subhead text-muted">
								<span class={['tabular-nums', now.outside && 'text-warning']}
									>{held ? deviation(now.deviationBp) : t.notBought}</span
								>
								<span class="tabular-nums">{t.targetOf(formatShare(item.targetBp))}</span>
							</span>
						</ListRow>
					{/each}
				</List>

				{#if data.others.length > 0}
					<List
						header={t.withoutTarget}
						heading="section"
						testid="without-goal"
						footer={t.withoutTargetHint}
					>
						{#each data.others as item (item.id)}
							<ListRow href={`/depot/wertpapiere/${item.id}`} title={item.name}>
								{#snippet trailing()}<Amount cents={item.valueCents} />{/snippet}
							</ListRow>
						{/each}
					</List>
				{/if}
			</div>

			<div class="min-w-0 space-y-6">
				<section aria-labelledby="calculator-heading" class="space-y-4">
					<h2 id="calculator-heading" class="px-1 text-title2">{t.calculator}</h2>
					{#if plan.status === 'sum'}
						<List testid="plan-problem">
							<ListRow
								href={GOALS}
								sheet
								title={t.changeTargets}
								subtitle={t.sumNotHundred(formatPercentBp(plan.sumBp))}
							/>
						</List>
					{:else if plan.status === 'missing-price'}
						<List testid="plan-problem" footer={t.noPriceHint}>
							{#each plan.ids as id (id)}
								<ListRow
									href={`/depot/wertpapiere/${id}`}
									title={byId.get(id)!.name}
									subtitle={t.priceMissing}
								/>
							{/each}
						</List>
					{:else if plan.status === 'ok'}
						<Segmented
							label={t.how}
							bind:value={mode}
							options={[
								{ value: 'buy', label: t.buyOnly },
								{ value: 'sell', label: t.sellToo }
							]}
						/>
						<List footer={mode === 'sell' ? t.taxHint : undefined}>
							<TextField
								label={t.deposit}
								amount
								suffix="€"
								placeholder={mode === 'sell' ? 'optional' : formsTexts.egAmount}
								bind:value={depositText}
								error={depositError}
							/>
						</List>

						<div class="space-y-6" aria-live="polite" data-testid="plan">
							{#each sides as side (side.title)}
								<List header={side.title} testid={`plan-${side.orders[0].side}`}>
									{#each side.orders as order (order.id)}
										<ListRow>
											<span class="line-clamp-2 block text-body break-words"
												>{byId.get(order.id)!.name}</span
											>
											<span class="amount block text-subhead whitespace-normal text-muted"
												>{orderText(order)}</span
											>
											{#snippet trailing()}
												<span class="text-right">
													<Amount cents={order.amountCents} class="block font-semibold" />
													<span class="block text-subhead text-muted tabular-nums"
														>{t.thenShare(formatShare(afterById.get(order.id)!.shareBp))}</span
													>
												</span>
											{/snippet}
										</ListRow>
									{/each}
								</List>
							{/each}
							{#if plan.orders.length > 0 && plan.leftoverCents > 0}
								<List label={t.rest}>
									<ListRow title={t.leftOver}>
										{#snippet trailing()}<Amount
												cents={plan.leftoverCents}
												testid="plan-leftover"
											/>{/snippet}
									</ListRow>
								</List>
							{/if}
							{#if summary}
								<p class="px-4 text-callout text-muted" data-testid="plan-summary">
									<AmountText text={summary} />
									{#if showFullDeposit && fullDeposit !== null}
										{t.exactBefore}
										<Amount cents={fullDeposit} class="font-semibold" />
										{t.exactAfter}
									{/if}
								</p>
							{/if}
						</div>
					{/if}
				</section>

				<div class="space-y-1.5 px-4 text-footnote text-muted">
					{#if data.oldPrices.length > 0}
						<p data-testid="old-prices">
							{t.oldPrices(
								data.oldPrices
									.map((price) => `${price.name} (${formatDate(price.date)})`)
									.join(', ')
							)}
						</p>
					{/if}
					<p>
						{t.disclaimer}
					</p>
				</div>
			</div>
		</div>
	{/if}
</Screen>
