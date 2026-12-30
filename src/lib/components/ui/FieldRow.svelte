<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		/** Label in the left column. */
		label: string;
		/** id of the input/button the label belongs to. */
		for?: string;
		/** This field is being edited (accent underline). */
		active?: boolean;
		error?: string | null;
		/** Something on the right, e.g. "Wiederholen". */
		aside?: Snippet;
		children: Snippet;
		testid?: string;
	}

	let { label, for: htmlFor, active = false, error, aside, children, testid }: Props = $props();
</script>

<div data-testid={testid}>
	<div
		class={[
			'relative flex min-h-row items-center gap-3 transition-[box-shadow] duration-150',
			active ? 'shadow-[inset_0_-2px_0_var(--type,var(--accent))]' : 'hairline-b'
		]}
	>
		<label for={htmlFor} class="w-[5.75rem] shrink-0 text-body text-muted">{label}</label>
		<div class="flex min-w-0 flex-1 items-center">{@render children()}</div>
		{@render aside?.()}
	</div>
	{#if error}
		<p class="pt-1 pl-[6.5rem] text-footnote text-negative" role="alert">{error}</p>
	{/if}
</div>
