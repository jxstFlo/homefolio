<script lang="ts">
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t } from '#lib/i18n/trades/index.ts';
	import { formatDate } from '#lib/dates.ts';
	import { cashEffect, TRADE_TYPE_LABELS } from '#lib/domain/portfolio.ts';
	import {
		formatPrice,
		formatQuantity,
		type Cents,
		type Price,
		type Quantity
	} from '#lib/money/index.ts';
	import type { TradeType } from '#lib/db/schema.ts';
	import Amount from './ui/Amount.svelte';
	import IconBadge from './ui/IconBadge.svelte';
	import List from './ui/List.svelte';
	import ListRow from './ui/ListRow.svelte';

	interface Row {
		id: string;
		date: string;
		type: TradeType;
		accountName: string;
		securityName: string | null;
		quantity: Quantity | null;
		price: Price | null;
		amountCents: Cents;
		feesCents: Cents;
		taxesCents: Cents;
		splitRatio: string | null;
		fromSavingsPlan: boolean;
	}

	interface Props {
		rows: Row[];
		showSecurity?: boolean;
		header?: string;
		heading?: 'group' | 'section';
		/** Without symbols, e.g. on the page of a security. */
		plain?: boolean;
		/** Shows the newest ones first and the rest on demand. */
		limit?: number;
	}

	let { rows, showSecurity = true, header, heading, plain = false, limit }: Props = $props();
	let all = $state(false);
	const shown = $derived(all || !limit ? rows : rows.slice(0, limit));

	/** Lists of all securities lead with the name, the page of a security with the type. */
	const named = (row: Row) => (showSecurity ? row.securityName : null);
	const what = (row: Row) =>
		[
			TRADE_TYPE_LABELS[row.type],
			formatDate(row.date),
			row.fromSavingsPlan ? commonTexts.savingsPlan : null
		]
			.filter(Boolean)
			.join(' · ');
	const amountOf = (row: Row) =>
		row.quantity === null
			? null
			: t.unitsAt(
					formatQuantity(row.quantity),
					row.price !== null ? ` × ${formatPrice(row.price)}` : ''
				);

	const ICONS: Partial<Record<TradeType, string>> = {
		buy: 'plus',
		sell: 'coins',
		dividend: 'percent',
		fee: 'tag',
		tax: 'shield',
		split: 'copy'
	};
</script>

<List {header} {heading} testid="trade-list">
	{#each shown as row (row.id)}
		{#snippet badge()}<IconBadge icon={ICONS[row.type] ?? 'transfer'} />{/snippet}
		<ListRow
			href={`/depot/transaktionen/${row.id}`}
			sheet
			chevron={false}
			leading={plain ? undefined : badge}
		>
			<!-- the amount shares only the first line, so the details below have the full width -->
			<span class="flex items-baseline justify-between gap-3">
				<span class="line-clamp-2 min-w-0 text-body break-words">{named(row) ?? what(row)}</span>
				<span class="shrink-0 text-right">
					{#if row.type === 'split'}
						<span class="amount text-muted">{row.splitRatio}</span>
					{:else if row.type === 'transfer_in' || row.type === 'transfer_out'}
						<Amount cents={row.amountCents} tone="muted" />
					{:else}
						<Amount cents={cashEffect(row)} tone="income" class="font-semibold" />
					{/if}
				</span>
			</span>
			{#if named(row)}
				<span class="block text-subhead break-words text-muted">{what(row)}</span>
			{/if}
			{#if amountOf(row)}
				<span class="amount block text-subhead break-words text-muted">{amountOf(row)}</span>
			{/if}
		</ListRow>
	{/each}
	{#if shown.length < rows.length}
		<ListRow onclick={() => (all = true)}>
			<span class="text-accent">{t.showAll(rows.length)}</span>
		</ListRow>
	{/if}
</List>
