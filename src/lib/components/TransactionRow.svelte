<script lang="ts">
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { addDays, formatDate, formatDayHeading, toIsoDate } from '#lib/dates.ts';
	import { ENTRY_TYPE_LABELS } from '#lib/domain/transactions.ts';
	import type { Cents } from '#lib/money/index.ts';
	import Amount from './ui/Amount.svelte';
	import IconBadge from './ui/IconBadge.svelte';
	import ListRow, { type SwipeAction } from './ui/ListRow.svelte';

	interface Row {
		id: string;
		date: string;
		type: 'expense' | 'income' | 'transfer' | 'adjustment';
		amountCents: Cents;
		accountName: string;
		counterAccountName?: string | null;
		categoryName: string | null;
		categoryColor: string | null;
		categoryIcon: string | null;
		payee: string | null;
		isSplit: boolean;
		tags?: string[];
	}

	interface Props {
		row: Row;
		/** Show the date in the second line (lists that are not grouped by day). */
		showDate?: boolean;
		/** Overview: no symbol, and only day and category in the second line. */
		plain?: boolean;
		/** Page of one account: day and category, without repeating the account. */
		hideAccount?: boolean;
		/** The list has a heading for each day, so the row does not repeat it. */
		hideDay?: boolean;
		actions?: SwipeAction[];
	}

	let {
		row,
		showDate = false,
		plain = false,
		hideAccount = false,
		hideDay = false,
		actions = []
	}: Props = $props();

	const title = $derived(
		row.payee ??
			(row.type === 'transfer'
				? commonTexts.transfer
				: (row.categoryName ?? (row.isSplit ? commonTexts.splitUp : ENTRY_TYPE_LABELS[row.type])))
	);
	const subtitle = $derived.by(() => {
		if (plain || (hideAccount && row.type !== 'transfer')) {
			const what =
				row.type === 'transfer' || row.type === 'adjustment'
					? ENTRY_TYPE_LABELS[row.type]
					: row.isSplit
						? commonTexts.splitUp
						: (row.categoryName ?? commonTexts.noCategory);
			if (hideDay) return what;
			// the weekday would push the category out of the line
			const day =
				row.date >= addDays(toIsoDate(), -1) ? formatDayHeading(row.date) : formatDate(row.date);
			return `${day}, ${what}`;
		}
		let text: string;
		if (row.type === 'transfer' && row.counterAccountName === undefined) {
			text = row.accountName;
		} else if (row.type === 'transfer') {
			const from =
				row.amountCents < 0
					? row.accountName
					: (row.counterAccountName ?? navigationTexts.portfolio);
			const to =
				row.amountCents < 0
					? (row.counterAccountName ?? navigationTexts.portfolio)
					: row.accountName;
			text = `${from} → ${to}`;
		} else {
			text = `${row.isSplit ? commonTexts.splitUp : (row.categoryName ?? commonTexts.noCategory)} · ${row.accountName}`;
		}
		if (showDate) text = `${formatDate(row.date)} · ${text}`;
		const tags = (row.tags ?? []).map((tag) => `#${tag}`).join(' ');
		return tags ? `${text} ${tags}` : text;
	});
</script>

{#snippet badge()}
	{#if row.type === 'transfer'}
		<IconBadge icon="transfer" />
	{:else}
		<IconBadge icon={row.isSplit ? 'copy' : row.categoryIcon} color={row.categoryColor} />
	{/if}
{/snippet}

<ListRow
	href={`/buchungen/${row.id}`}
	sheet
	chevron={false}
	{actions}
	label={undefined}
	leading={plain ? undefined : badge}
>
	<span class="line-clamp-2 text-body break-words">{title}</span>
	<span class="block truncate text-subhead text-muted">{subtitle}</span>
	{#snippet trailing()}
		<Amount
			cents={row.amountCents}
			tone={row.type === 'transfer' ? 'muted' : 'income'}
			class="font-semibold"
		/>
	{/snippet}
</ListRow>
