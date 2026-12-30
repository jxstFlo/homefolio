<script lang="ts">
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as homeTexts } from '#lib/i18n/home/index.ts';
	import { t as uiTexts } from '#lib/i18n/ui/index.ts';
	import { t } from '#lib/i18n/insights/index.ts';
	import { enhance } from '$app/forms';
	import AllocationCard from '#lib/components/AllocationCard.svelte';
	import Amount from '#lib/components/ui/Amount.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import { formatDate } from '#lib/dates.ts';
	import {
		DIMENSION_LABELS,
		DIMENSION_SHORT_LABELS,
		NO_DATA,
		NOT_APPLICABLE,
		OTHERS,
		SOURCE_LABELS
	} from '#lib/domain/look-through.ts';
	import { geoName } from '#lib/domain/geo.ts';
	import { cents, formatPercentBp } from '#lib/money/index.ts';
	import { toastError, updateInPlace } from '#lib/ui/forms.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const PALETTE = [
		'#2f5bea',
		'#0e9384',
		'#ea580c',
		'#9333ea',
		'#ca8a04',
		'#db2777',
		'#0891b2',
		'#65a30d',
		'#64748b'
	];
	const GREY = '#94a3b8';
	let refreshing = $state(false);
	let refreshForm = $state<HTMLFormElement>();

	const buckets = $derived(data.lookThrough.dimensions[data.dimension]);
	const excluded = $derived(data.lookThrough.excludedCents[data.dimension]);
	/** The donut shows the largest 8 buckets; the rest is "Weitere". */
	/** The largest 8 buckets get a colour; smaller ones are merged into "Weitere (n)". */
	const slices = $derived.by(() => {
		const fixed = new Set<string>([OTHERS, NOT_APPLICABLE, NO_DATA]);
		const main = buckets.filter((b) => !fixed.has(b.key));
		const head = main.length > 9 ? main.slice(0, 8) : main;
		const tail = main.length > 9 ? main.slice(8) : [];
		const slice = (name: string, valueCents: number, shareBp: number, color: string) => ({
			name,
			totalCents: cents(valueCents),
			shareBp,
			color
		});
		return [
			...head.map((b, index) =>
				slice(geoName(b.key), b.valueCents, b.shareBp, PALETTE[index % PALETTE.length])
			),
			...(tail.length > 0
				? [
						slice(
							t.more(tail.length),
							tail.reduce((sum, b) => sum + b.valueCents, 0),
							tail.reduce((sum, b) => sum + b.shareBp, 0),
							GREY
						)
					]
				: []),
			...buckets
				.filter((b) => fixed.has(b.key))
				.map((b) => slice(geoName(b.key), b.valueCents, b.shareBp, GREY))
		];
	});
	const hints = $derived(
		data.lookThrough.funds.flatMap((fund) => {
			const list: { id: string; name: string; text: string }[] = [];
			if (fund.lastError)
				list.push({
					id: `${fund.securityId}-error`,
					name: fund.name,
					text: t.notLoaded(fund.lastError)
				});
			if (fund.source === null)
				list.push({
					id: `${fund.securityId}-none`,
					name: fund.name,
					text: t.noDataHint
				});
			else if (fund.stale)
				list.push({
					id: `${fund.securityId}-stale`,
					name: fund.name,
					text: t.old(formatDate(fund.asOf!))
				});
			else if (fund.missing.length > 0)
				list.push({
					id: `${fund.securityId}-missing`,
					name: fund.name,
					text: t.withoutData(fund.missing.map((d) => DIMENSION_LABELS[d]).join(', '))
				});
			return list;
		})
	);
</script>

<Screen
	title={commonTexts.insights}
	back={data.account
		? { href: `/konten/${data.account.id}`, label: data.account.name }
		: { href: '/depot/analyse', label: commonTexts.analysis }}
	privacy
>
	{#if data.lookThrough.totalCents === 0}
		<EmptyState
			icon="pie"
			title={t.empty}
			text={data.account ? t.emptyAccount(data.account.name) : t.emptyHint}
		/>
	{:else}
		<p class="-mt-2 mb-4 px-1 text-callout text-muted">
			{#if data.account}
				{t.introAccount(data.account.name)}
			{:else}
				{t.intro}
			{/if}
		</p>
		<Segmented
			class="mb-6"
			label={t.splitChoice}
			value={data.dimension}
			options={(Object.keys(DIMENSION_LABELS) as (keyof typeof DIMENSION_LABELS)[]).map((d) => ({
				value: d,
				label: DIMENSION_SHORT_LABELS[d],
				href: data.account ? `?konto=${data.account.id}&nach=${d}` : `?nach=${d}`
			}))}
		/>

		<div class="space-y-10">
			<div data-testid="look-through">
				<AllocationCard title={DIMENSION_LABELS[data.dimension]} {slices} />
				{#if excluded > 0}
					<p class="px-4 pt-1.5 text-footnote text-muted" data-testid="look-through-excluded">
						{t.excludedBefore}<Amount cents={cents(excluded)} />{t.excludedAfter[data.dimension]}
					</p>
				{/if}
			</div>

			{#if data.lookThrough.top.length > 0}
				<List header={t.largest} heading="section" footer={t.largestHint} testid="top-holdings">
					{#each data.lookThrough.top as holding (holding.isin ?? holding.name)}
						<ListRow chevron={false}>
							<span class="line-clamp-2 block text-body break-words">{holding.name}</span>
							<span class="block text-subhead text-muted"
								><span class="tabular-nums">{formatPercentBp(holding.shareBp)}</span>
								{t.ofDepot}</span
							>
							{#snippet trailing()}<Amount cents={cents(holding.valueCents)} />{/snippet}
						</ListRow>
					{/each}
				</List>
			{/if}

			{#if data.lookThrough.funds.length > 0}
				<List
					header={t.sources}
					heading="section"
					footer={t.sourcesHint(formatDate(data.indexDataAsOf))}
					testid="fund-sources"
				>
					{#each data.lookThrough.funds as fund (fund.securityId)}
						<ListRow
							href={`/depot/wertpapiere/${fund.securityId}`}
							title={fund.name}
							subtitle={fund.source
								? `${SOURCE_LABELS[fund.source]}${fund.asOf ? t.asOfSuffix(formatDate(fund.asOf)) : ''}`
								: t.noData}
						/>
					{/each}
				</List>
			{/if}

			{#if hints.length > 0}
				<List header={homeTexts.notices} heading="section" testid="look-through-hints">
					{#each hints as hint (hint.id)}
						<ListRow title={hint.name} subtitle={hint.text} chevron={false} />
					{/each}
				</List>
			{/if}

			<form
				bind:this={refreshForm}
				method="POST"
				action="?/refresh"
				use:enhance={() => {
					refreshing = true;
					return async (answer) => {
						const { result } = answer;
						refreshing = false;
						if (result.type === 'error') return toastError(result);
						await updateInPlace(answer);
						if (result.type === 'success')
							toast(String(result.data?.refreshed ?? t.updated), { kind: 'ok' });
						else if (result.type === 'failure')
							toast(String(result.data?.refreshError ?? commonTexts.notWorked), {
								kind: 'error'
							});
					};
				}}
			>
				<List
					footer={data.fundDataEnabled
						? [
								t.refreshHint,
								data.lastRun && t.lastRefresh(formatDate(data.lastRun.startedAt.slice(0, 10)))
							]
								.filter(Boolean)
								.join(' ')
						: t.providerOffHint}
				>
					{#if data.fundDataEnabled}
						<ListRow
							title={refreshing ? uiTexts.refreshing : t.updateNow}
							onclick={refreshing ? undefined : () => refreshForm?.requestSubmit()}
							chevron={false}
						/>
					{:else}
						<ListRow title={t.toSettings} href="/einstellungen" />
					{/if}
				</List>
			</form>
		</div>
	{/if}
</Screen>
