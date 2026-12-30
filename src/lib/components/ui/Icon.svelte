<script lang="ts">
	import { icons, type IconName } from './icons.ts';

	interface Props {
		name: IconName;
		/** Size in px (default 24). */
		size?: number;
		class?: string;
	}

	let { name, size = 24, class: className = '' }: Props = $props();
</script>

<svg
	xmlns="http://www.w3.org/2000/svg"
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="1.8"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
	class={['shrink-0', className]}
>
	{#each icons[name] as d (d)}
		<path {d} />
	{/each}
</svg>
