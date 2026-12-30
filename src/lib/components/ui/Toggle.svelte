<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLLiAttributes } from 'svelte/elements';

	interface Props extends Omit<HTMLLiAttributes, 'onchange' | 'value' | 'children'> {
		label: string;
		name?: string;
		/** Sent instead of "on" (several toggles with the same name). */
		value?: string;
		checked?: boolean;
		hint?: string;
		onchange?: (checked: boolean) => void;
		testid?: string;
		/** Right of the switch, e.g. the handle for moving the row. */
		trailing?: Snippet;
	}

	let {
		label,
		name,
		value,
		checked = $bindable(false),
		hint,
		onchange,
		testid,
		trailing,
		...rest
	}: Props = $props();
	const id = $props.id();
</script>

<li class="flex list-none items-stretch bg-surface" {...rest}>
	<label for={id} class="flex min-w-0 flex-1 pl-4" data-testid={testid}>
		<span class="row-sep flex min-h-row flex-1 items-center gap-3 py-2 pr-4">
			<span class="min-w-0 flex-1">
				<span class="block text-body">{label}</span>
				{#if hint}<span class="block text-footnote text-muted">{hint}</span>{/if}
			</span>
			<span class="relative inline-flex shrink-0">
				<input
					{id}
					type="checkbox"
					role="switch"
					{name}
					{value}
					class="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
					bind:checked
					onchange={() => onchange?.(checked)}
				/>
				<span
					class="h-[31px] w-[51px] rounded-full bg-surface-2 transition-colors duration-200 peer-checked:bg-positive peer-focus-visible:outline-2 peer-focus-visible:outline-accent"
				></span>
				<span
					class="pointer-events-none absolute top-[2px] left-[2px] size-[27px] rounded-full bg-white shadow-float transition-transform duration-200 ease-ios peer-checked:translate-x-5"
				></span>
			</span>
		</span>
	</label>
	{#if trailing}
		<span class="row-sep -ml-2 flex items-center pr-1">{@render trailing()}</span>
	{/if}
</li>
