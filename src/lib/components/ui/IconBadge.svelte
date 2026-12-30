<script lang="ts">
	import Icon from './Icon.svelte';
	import { icons, type IconName } from './icons.ts';

	interface Props {
		/** Icon name; unknown names fall back to a tag. */
		icon?: string | null;
		/** Short text instead of an icon (bank abbreviation). */
		text?: string | null;
		/** Colour from the data (category or bank), shown as a calm tint; null = neutral grey. */
		color?: string | null;
		shape?: 'circle' | 'square';
		size?: 'md' | 'lg';
	}

	let { icon, text, color, shape = 'circle', size = 'md' }: Props = $props();
	const name = $derived((icon && icon in icons ? icon : 'tag') as IconName);
</script>

<span
	class={[
		'flex shrink-0 items-center justify-center font-bold',
		size === 'lg' ? 'size-11' : 'size-9',
		shape === 'circle' ? 'rounded-full' : 'rounded-sm',
		color ? 'badge-tint' : 'bg-surface-2 text-muted'
	]}
	style:--badge={color}
	aria-hidden="true"
>
	{#if text}
		<span class="text-footnote leading-none">{text}</span>
	{:else}
		<Icon {name} size={size === 'lg' ? 22 : 20} />
	{/if}
</span>
