<script lang="ts" generics="T extends string">
	interface Props {
		/** With `href` the segments are links (e.g. a period in the address). */
		options: readonly { value: T; label: string; href?: string }[];
		value: T;
		/** Accessible name of the group. */
		label: string;
		/** Name of a hidden input, so the choice is sent with the form. */
		name?: string;
		onchange?: (value: T) => void;
		/** Colour of the selected segment (e.g. the booking type); default: plain white thumb. */
		color?: string;
		class?: string;
	}

	let {
		options,
		value = $bindable(),
		label,
		name,
		onchange,
		color,
		class: className = ''
	}: Props = $props();

	const segment = (selected: boolean) => [
		'relative flex min-h-tap items-center justify-center rounded-full px-2 text-subhead press',
		!selected
			? 'font-medium text-muted hover:text-fg'
			: ['font-semibold', color ? 'text-accent-fg' : 'text-fg']
	];
	/** Position of the sliding thumb; a coloured segment is filled itself. */
	const index = $derived(color ? -1 : options.findIndex((option) => option.value === value));
</script>

<!-- The one segmented control of the app: calm track, the thumb slides. -->
<div
	class={['relative grid auto-cols-fr grid-flow-col rounded-full glass-flat p-1', className]}
	role="group"
	aria-label={label}
>
	{#if index >= 0}
		<span
			class="absolute inset-y-1 left-1 rounded-full bg-glass-selected transition-transform duration-300 ease-spring motion-reduce:transition-none"
			style:width={`calc((100% - 0.5rem) / ${options.length})`}
			style:transform={`translateX(${index * 100}%)`}
			aria-hidden="true"
		></span>
	{/if}
	{#each options as option (option.value)}
		{@const selected = value === option.value}
		{#if option.href}
			<a
				href={option.href}
				aria-current={selected ? 'true' : undefined}
				class={segment(selected)}
				style:background-color={selected && color ? color : undefined}
				data-sveltekit-reset={false}
			>
				{option.label}
			</a>
		{:else}
			<button
				type="button"
				aria-pressed={selected}
				class={segment(selected)}
				style:background-color={selected && color ? color : undefined}
				onclick={() => {
					value = option.value;
					onchange?.(option.value);
				}}
			>
				{option.label}
			</button>
		{/if}
	{/each}
</div>
{#if name}<input type="hidden" {name} {value} />{/if}
