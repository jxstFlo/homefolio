<script lang="ts">
	import Icon from './Icon.svelte';
	import { icons, type IconName } from './icons.ts';

	interface Props {
		/** Icon in the middle; unknown names fall back to a tag. */
		icon: string;
		/** Share in basis points (10 000 = full ring); values above are capped visually. */
		valueBp: number | null;
		level: 'ok' | 'warn' | 'over';
		/** With a label the ring is a progress bar for screen readers, otherwise decoration. */
		label?: string;
		class?: string;
	}

	let { icon, valueBp, level, label, class: className = 'size-11' }: Props = $props();
	const RADIUS = 24;
	const LENGTH = 2 * Math.PI * RADIUS;
	const share = $derived(Math.max(0, Math.min(10_000, valueBp ?? 0)) / 10_000);
	const name = $derived((icon in icons ? icon : 'tag') as IconName);
</script>

<!-- Fills with what is used up: blue, from 80 % orange, from 100 % red. -->
<span
	class={[
		'relative flex shrink-0 items-center justify-center',
		level === 'ok' ? 'text-fg' : level === 'warn' ? 'text-warning' : 'text-negative',
		className
	]}
	role={label ? 'progressbar' : undefined}
	aria-label={label}
	aria-valuemin={label ? 0 : undefined}
	aria-valuemax={label ? 100 : undefined}
	aria-valuenow={label ? Math.floor(share * 100) : undefined}
	data-level={level}
>
	<svg
		class="absolute inset-0 size-full -rotate-90"
		viewBox="0 0 54 54"
		fill="none"
		stroke-width="5"
		aria-hidden="true"
	>
		<circle cx="27" cy="27" r={RADIUS} class="stroke-surface-2" />
		{#if share > 0}
			<circle
				cx="27"
				cy="27"
				r={RADIUS}
				stroke-linecap="round"
				stroke-dasharray={`${share * LENGTH} ${LENGTH}`}
				class={level === 'ok' ? 'stroke-accent' : 'stroke-current'}
			/>
		{/if}
	</svg>
	<Icon {name} size={20} />
</span>
