<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		/** Small heading inside the card. */
		title?: string;
		/** Link in the heading row, e.g. "Alle". */
		link?: { href: string; label: string };
		class?: string;
		testid?: string;
		children: Snippet;
	}

	let { title, link, class: className = '', testid, children }: Props = $props();
</script>

<section class={['min-w-0 rounded-xl bg-surface p-4', className]} data-testid={testid}>
	{#if title || link}
		<header class="-mt-1 mb-2 flex min-h-tap items-center justify-between gap-3">
			{#if title}<h2 class="text-headline">{title}</h2>{/if}
			{#if link}
				<a
					href={link.href}
					class="press relative -mr-2 inline-flex min-h-tap items-center rounded-full px-2 text-body text-accent"
					>{link.label}</a
				>
			{/if}
		</header>
	{/if}
	{@render children()}
</section>
