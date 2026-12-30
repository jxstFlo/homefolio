<script lang="ts">
	import type { Snippet } from 'svelte';
	import { formatCents, type Cents } from '#lib/money/index.ts';

	interface Props {
		/** Without a link the tile only shows its number. */
		href?: string;
		title: string;
		/** The number of the tile; null shows a dash. */
		amount: Cents | null;
		/** One short line below the number. */
		note?: Snippet;
		/** Test id of the number. */
		testid?: string;
	}

	let { href, title, amount, note, testid }: Props = $props();
	const text = $derived(amount === null ? '–' : formatCents(amount));
</script>

<!-- Like a widget: a title, one number, one line. Two side by side; with a link the whole tile is tappable. -->
<svelte:element
	this={href ? 'a' : 'div'}
	{href}
	class={[
		'relative flex min-h-[116px] min-w-0 flex-col rounded-xl bg-surface p-4 text-fg',
		href && 'press press-wide'
	]}
>
	<span class="text-subhead font-semibold text-muted">{title}</span>
	<!-- long amounts get smaller instead of leaving the tile -->
	<span class="@container mt-auto block pt-3">
		<span
			class="amount block text-title2 tracking-tight whitespace-nowrap"
			style:font-size={`min(22px, 100cqi / ${Math.max(text.length, 6) * 0.6})`}
			data-testid={testid}>{text}</span
		>
	</span>
	{#if note}<span class="text-subhead text-muted">{@render note()}</span>{/if}
</svelte:element>
