<script lang="ts">
	import { t } from '#lib/i18n/bookings/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { formatDate } from '#lib/dates.ts';
	import type { Cents } from '#lib/money/index.ts';
	import Amount from './ui/Amount.svelte';
	import IconBadge from './ui/IconBadge.svelte';
	import ListRow from './ui/ListRow.svelte';

	interface Props {
		row: {
			date: string;
			name: string;
			type: 'expense' | 'income' | 'transfer';
			amountCents: Cents;
			accountName: string;
			counterAccountName: string | null;
			categoryIcon: string | null;
			categoryColor: string | null;
			href: string;
		};
		/** Due already, but not booked yet: says since when. */
		overdue?: boolean;
		/** Page of one account: without repeating the account. */
		hideAccount?: boolean;
	}

	let { row, overdue = false, hideAccount = false }: Props = $props();

	const subtitle = $derived.by(() => {
		const state = overdue ? t.dueOn(formatDate(row.date)) : t.planned;
		if (row.type === 'transfer') {
			const other = row.counterAccountName ?? navigationTexts.portfolio;
			const [from, to] = row.amountCents < 0 ? [row.accountName, other] : [other, row.accountName];
			return `${state} · ${from} → ${to}`;
		}
		return hideAccount ? state : `${state} · ${row.accountName}`;
	});
	// orders open as a sheet like a booking; the list of waiting ones and an account are pages
	const sheet = $derived(/^\/(dauerauftraege|depot\/sparplaene)\/./.test(row.href));
</script>

{#snippet badge()}
	{#if row.type === 'transfer'}
		<IconBadge icon="transfer" />
	{:else}
		<IconBadge icon={row.categoryIcon ?? 'repeat'} color={row.categoryColor} />
	{/if}
{/snippet}

<ListRow href={row.href} {sheet} chevron={false} leading={badge} testid="planned-row">
	<span class="line-clamp-2 text-body break-words text-muted">{row.name}</span>
	<span class="block truncate text-subhead text-muted">{subtitle}</span>
	{#snippet trailing()}
		<Amount
			cents={row.amountCents}
			tone={row.type === 'transfer' ? 'muted' : 'income'}
			class="font-semibold"
		/>
	{/snippet}
</ListRow>
