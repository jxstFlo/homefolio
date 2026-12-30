<script lang="ts">
	import { t } from '#lib/i18n/ui/index.ts';
	import type { Snippet } from 'svelte';
	import IconButton from './IconButton.svelte';

	interface Props {
		title: string;
		onclose: () => void;
		/** Colour of the active choice / OK key (CSS colour, e.g. `var(--negative)`). */
		color?: string;
		/** Height in px, so the form can make room for the panel. */
		height?: number;
		children: Snippet;
		testid?: string;
	}

	let { title, onclose, color, height = $bindable(0), children, testid }: Props = $props();

	// A swipe on the panel must not drag the sheet behind it.
	function keepTouches(node: HTMLElement) {
		const stop = (event: TouchEvent) => event.stopPropagation();
		node.addEventListener('touchstart', stop, { passive: true });
		return () => node.removeEventListener('touchstart', stop);
	}
</script>

<!-- Docked at the bottom like a keyboard: amounts, categories and accounts are chosen in the
     thumb zone without leaving the form. Inside a sheet it sits at the bottom of the sheet. -->
<!-- Higher than a system keyboard: above the home indicator plus extra room, so the lowest row
     is in easy reach of the thumb. -->
<section
	class="fixed inset-x-0 bottom-0 z-[55] bg-bg pb-[calc(env(safe-area-inset-bottom)+1.25rem)] shadow-float"
	style:--type={color}
	data-dock-panel
	data-testid={testid}
	bind:clientHeight={height}
	{@attach keepTouches}
>
	<header class="flex min-h-tap items-center gap-1 bg-surface-2 pr-1 pl-4">
		<h2 class="min-w-0 flex-1 truncate text-headline">{title}</h2>
		<IconButton icon="x" label={t.closeInput} class="text-fg" onclick={onclose} />
	</header>
	{@render children()}
</section>
