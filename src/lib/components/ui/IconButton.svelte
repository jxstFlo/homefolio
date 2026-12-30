<script lang="ts">
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	type Props = HTMLButtonAttributes & {
		icon: IconName;
		/** Accessible name – icon buttons have no visible text. */
		label: string;
		/** `filled` = round grey background (e.g. close button in a sheet). */
		filled?: boolean;
	};

	let { icon, label, filled = false, class: className = '', ...rest }: Props = $props();
</script>

<button
	type="button"
	aria-label={label}
	title={label}
	class={[
		'press relative inline-flex size-tap shrink-0 items-center justify-center rounded-full text-fg',
		className
	]}
	{...rest}
>
	{#if filled}
		<span class="flex size-8 items-center justify-center rounded-full bg-surface-2 text-muted">
			<Icon name={icon} size={18} />
		</span>
	{:else}
		<Icon name={icon} size={24} />
	{/if}
</button>
