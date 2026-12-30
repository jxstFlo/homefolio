<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props {
		icon: IconName;
		title: string;
		/** Explains what the user can do here. */
		text: string;
		/** One call to action (usually a large Button). */
		children?: Snippet;
	}

	let { icon, title, text, children }: Props = $props();
</script>

<div class="flex flex-col items-center px-6 py-12 text-center" data-testid="empty-state">
	<div
		class="mb-4 flex size-16 items-center justify-center rounded-full bg-accent-soft text-accent"
	>
		<Icon name={icon} size={30} />
	</div>
	<h2 class="text-title3">{title}</h2>
	<p class="mt-2 max-w-sm text-body text-muted">{text}</p>
	{#if children}
		<div class="mt-6 w-full max-w-sm">{@render children()}</div>
	{/if}
</div>
