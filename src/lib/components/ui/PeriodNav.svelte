<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	interface Step {
		href: string;
		label: string;
	}

	interface Props {
		/** „Dezember 2026“ */
		title: string;
		/** Leave out at the first or last period. */
		previous?: Step;
		next?: Step;
		label: string;
		testid?: string;
		/** Below the title, e.g. the way back to the current month. */
		children?: Snippet;
	}

	let { title, previous, next, label, testid, children }: Props = $props();
</script>

{#snippet step(target: Step, icon: 'chevronLeft' | 'chevron')}
	<a
		href={target.href}
		class="press relative flex size-tap items-center justify-center rounded-full bg-surface text-accent"
		aria-label={target.label}
	>
		<Icon name={icon} size={22} />
	</a>
{/snippet}

<!-- One period back and forth; the title stands between the two arrows. -->
<nav class="flex items-center justify-between gap-2 md:max-w-[400px]" aria-label={label}>
	{#if previous}{@render step(previous, 'chevronLeft')}{:else}<span class="size-tap"></span>{/if}
	<div class="text-center">
		<p class="text-headline" data-testid={testid}>{title}</p>
		{@render children?.()}
	</div>
	{#if next}{@render step(next, 'chevron')}{:else}<span class="size-tap"></span>{/if}
</nav>
