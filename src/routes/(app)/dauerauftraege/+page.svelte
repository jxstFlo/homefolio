<script lang="ts">
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as categoriesTexts } from '#lib/i18n/categories/index.ts';
	import { t } from '#lib/i18n/standingOrders/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { refreshAll } from '$app/navigation';
	import ActionSheet from '#lib/components/ui/ActionSheet.svelte';
	import Amount from '#lib/components/ui/Amount.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import IconBadge from '#lib/components/ui/IconBadge.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { formatDate } from '#lib/dates.ts';
	import { cents } from '#lib/money/index.ts';
	import { postAction } from '#lib/ui/actions.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const signed = (type: string, amount: number) => cents(type === 'income' ? amount : -amount);
	let chosen = $state<(typeof data.pending)[number] | null>(null);
	let resolved = $state<string[]>([]);
	const pending = $derived(data.pending.filter((entry) => !resolved.includes(entry.id)));

	async function resolve(id: string, book: boolean) {
		resolved = [...resolved, id];
		const ok = await postAction(`/dauerauftraege?/${book ? 'confirm' : 'skip'}`, { id });
		await refreshAll();
		resolved = resolved.filter((entry) => entry !== id);
		if (ok) toast(book ? t.booked : t.skipped);
		else toast(commonTexts.notWorked, { kind: 'error' });
	}
</script>

<Screen
	title={navigationTexts.standingOrders}
	back={{ href: '/mehr', label: navigationTexts.more }}
	privacy
	refresh
	wide={data.items.length > 0}
	add={{ label: t.add, onclick: () => openSheet('/dauerauftraege/neu') }}
>
	{#if data.items.length > 0}
		<section class="mb-8 px-1" aria-label={t.fixedCosts}>
			<HeroAmount cents={data.fixedCosts.monthlyCents} testid="fixed-monthly" />
			<p class="mt-0.5 text-callout text-muted">
				{t.fixedCostsMonthly}
				<Amount cents={data.fixedCosts.yearlyCents} />
				{data.fixedCosts.planned ? commonTexts.inTwelveMonths : commonTexts.perYear}
			</p>
			{#if data.fixedCosts.planned}
				<p class="mt-0.5 text-callout text-muted" data-testid="fixed-planned">
					{commonTexts.fromDay(formatDate(data.fixedCosts.planned.date))}: <Amount
						cents={data.fixedCosts.planned.monthlyCents}
					/>
					{commonTexts.perMonth}
				</p>
			{/if}
		</section>
	{/if}

	<div class="space-y-10">
		{#if pending.length > 0}
			<List header={t.waiting} footer={t.waitingHint} testid="pending-list">
				{#each pending as entry (entry.id)}
					<ListRow
						title={entry.name}
						subtitle={t.dueOn(formatDate(entry.dueDate))}
						onclick={() => (chosen = entry)}
						actions={[
							{
								label: t.skip,
								icon: 'x',
								tone: 'neutral',
								run: () => resolve(entry.id, false)
							},
							{
								label: commonTexts.book,
								icon: 'check',
								tone: 'accent',
								run: () => resolve(entry.id, true)
							}
						]}
					>
						{#snippet leading()}<Icon name="clock" size={24} class="text-warning" />{/snippet}
						{#snippet trailing()}<Amount
								cents={signed(entry.type, entry.amountCents)}
								tone="income"
								class="font-semibold"
							/>{/snippet}
					</ListRow>
				{/each}
			</List>
		{/if}

		{#if data.items.length === 0}
			<EmptyState icon="repeat" title={t.empty} text={t.emptyHint} />
		{:else}
			<div
				class="grid grid-cols-1 items-start gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
			>
				<List header={t.all} heading="section">
					{#each data.items as item (item.id)}
						<ListRow
							href={`/dauerauftraege/${item.id}`}
							sheet
							chevron={false}
							dimmed={!item.active}
						>
							{#snippet leading()}
								{#if item.type === 'transfer'}
									<IconBadge icon="transfer" />
								{:else}
									<IconBadge icon={item.categoryIcon} color={item.categoryColor} />
								{/if}
							{/snippet}
							<span class="block truncate text-body"
								>{item.name}{#if item.isSubscription}<span class="ml-1.5 text-footnote text-muted"
										>{t.subscription}</span
									>{/if}</span
							>
							<span class="line-clamp-2 block text-subhead text-muted">
								{item.intervalLabel} · {item.active ? formatDate(item.nextDueDate) : t.ended}
							</span>
							{#if item.planned}<span class="block text-subhead text-muted"
									>{commonTexts.fromDay(formatDate(item.planned.validFrom))}: <Amount
										cents={item.planned.amountCents}
									/></span
								>{/if}
							{#snippet trailing()}<Amount
									cents={signed(item.type, item.amountCents)}
									tone={item.type === 'transfer' ? 'muted' : 'income'}
									class="font-semibold"
								/>{/snippet}
						</ListRow>
					{/each}
				</List>

				<div class="min-w-0 space-y-10">
					{#if data.fixedCosts.groups.length > 0}
						<List header={t.fixedByCategory} heading="section">
							{#each data.fixedCosts.groups as group (group.name)}
								<ListRow title={group.name}>
									{#snippet trailing()}
										<span class="text-right">
											<Amount cents={group.monthlyCents} class="block" />
											<span class="block text-footnote text-muted"
												><Amount cents={group.yearlyCents} /> {commonTexts.perYear}</span
											>
										</span>
									{/snippet}
								</ListRow>
							{/each}
						</List>
					{/if}

					{#if data.subscriptions.length > 0}
						<List header={categoriesTexts.defaults.subscriptions} heading="section">
							{#each data.subscriptions as sub (sub.id)}
								<ListRow
									title={sub.name}
									subtitle={sub.cancelByDate ? t.cancelBy(formatDate(sub.cancelByDate)) : undefined}
								>
									{#snippet trailing()}<Amount cents={sub.monthlyCents} />{/snippet}
								</ListRow>
							{/each}
						</List>
					{/if}
				</div>
			</div>
		{/if}
	</div>
</Screen>

{#if chosen}
	{@const entry = chosen}
	<ActionSheet
		title={entry.name}
		message={t.dueOn(formatDate(entry.dueDate))}
		actions={[
			{ label: t.bookNow, icon: 'check', run: () => resolve(entry.id, true) },
			{ label: t.skip, icon: 'x', destructive: true, run: () => resolve(entry.id, false) }
		]}
		onclose={() => (chosen = null)}
	/>
{/if}
