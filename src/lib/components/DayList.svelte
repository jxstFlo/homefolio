<script lang="ts">
	import type { Cents } from '#lib/money/index.ts';
	import type { Snippet } from 'svelte';
	import Amount from './ui/Amount.svelte';
	import List from './ui/List.svelte';

	interface Props {
		heading: string;
		/** Income minus expenses of the day. */
		sumCents: Cents;
		/** Money at the end of the day, in grey below the date; without it nothing is shown. */
		availableCents?: Cents | null;
		/** "verfügbar" or "Kontostand". */
		word?: string | null;
		children: Snippet;
	}

	let { heading, sumCents, availableCents = null, word = null, children }: Props = $props();
</script>

{#snippet sum()}
	<Amount cents={sumCents} tone="income" class="text-footnote text-muted" />
{/snippet}

{#snippet available()}
	<!-- a balance: hidden in privacy mode, also in the bookings area -->
	<Amount cents={availableCents!} class="amount-balance amount-lead" testid="day-available" />
	{word}
{/snippet}

<List
	header={heading}
	aside={sum}
	note={word !== null && availableCents !== null ? available : undefined}
>
	{@render children()}
</List>
