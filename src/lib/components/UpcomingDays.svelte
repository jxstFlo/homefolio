<script lang="ts">
	import { t } from '#lib/i18n/bookings/index.ts';
	import { tick } from 'svelte';
	import { formatDate, formatDayHeading } from '#lib/dates.ts';
	import type { UpcomingGroup } from '#lib/server/services/available.ts';
	import type { TransactionRow as Row } from '#lib/server/services/transactions.ts';
	import DayList from './DayList.svelte';
	import PlannedRow from './PlannedRow.svelte';
	import TransactionRow from './TransactionRow.svelte';
	import Icon from './ui/Icon.svelte';
	import List from './ui/List.svelte';
	import ListRow, { type SwipeAction } from './ui/ListRow.svelte';

	interface Props {
		/** The furthest day first, see `upcomingDays`. */
		groups: UpcomingGroup[];
		word: string | null;
		hideAccount?: boolean;
		actions?: (row: Row) => SwipeAction[];
	}

	let { groups, word, hideAccount = false, actions }: Props = $props();

	let open = $state(false);
	let toggle = $state<HTMLElement>()!;

	const count = $derived(
		groups.reduce((sum, group) => sum + group.booked.length + group.planned.length, 0)
	);
	const lastDay = $derived(groups[0]?.date);

	/**
	 * The later days appear above the row that was tapped, the next one closest to it. The page
	 * moves along, so the row stays under the finger or gives way to about half a screen of them.
	 */
	async function switchOpen() {
		const before = toggle.getBoundingClientRect().top;
		open = !open;
		await tick();
		const target = open ? Math.max(before, window.innerHeight * 0.55) : before;
		window.scrollBy({ top: toggle.getBoundingClientRect().top - target, behavior: 'instant' });
	}
</script>

{#if count > 0}
	{#if open}
		<div class="space-y-6" data-testid="upcoming-list">
			{#each groups as group (group.date)}
				<DayList
					heading={group.date ? formatDayHeading(group.date) : t.notBookedYet}
					sumCents={group.sumCents}
					availableCents={group.availableCents}
					{word}
				>
					{#each group.booked as row (row.id)}
						<TransactionRow {row} hideDay {hideAccount} actions={actions?.(row)} />
					{/each}
					{#each group.planned as row (row.key)}
						<PlannedRow {row} overdue={group.date === null} {hideAccount} />
					{/each}
				</DayList>
			{/each}
		</div>
	{/if}
	<div bind:this={toggle}>
		<List label={t.upcoming}>
			<ListRow
				title={t.upcoming}
				subtitle={lastDay
					? t.upcomingUntil(count, formatDate(lastDay))
					: t.countNotBookedYet(count)}
				onclick={switchOpen}
				pressed={open}
				testid="upcoming-toggle"
			>
				{#snippet leading()}<Icon name="calendar" size={22} class="text-accent" />{/snippet}
				{#snippet trailing()}
					<Icon
						name="chevron"
						size={18}
						class={`text-muted transition-transform duration-300 ease-ios ${open ? 'rotate-90' : '-rotate-90'}`}
					/>
				{/snippet}
			</ListRow>
		</List>
	</div>
{/if}
