<script lang="ts" module>
	export interface SwipeAction {
		label: string;
		icon: import('./icons.ts').IconName;
		tone?: 'destructive' | 'neutral' | 'accent';
		run: () => void;
	}

	// Only one row shows its swipe actions at a time (like iOS).
	let closeOpenRow: (() => void) | null = null;
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { sheetLink } from '#lib/ui/sheets.svelte.ts';
	import AmountText from './AmountText.svelte';
	import Icon from './Icon.svelte';

	interface Props {
		/** Link target – the whole row is tappable. */
		href?: string;
		/** Open the link as a bottom sheet (forms). */
		sheet?: boolean;
		/** Click handler – the whole row becomes a button. */
		onclick?: () => void;
		title?: string;
		subtitle?: string;
		/** Left: icon or badge. */
		leading?: Snippet;
		/** Right: amount, value or control. */
		trailing?: Snippet;
		/** Replaces title/subtitle with own content. */
		children?: Snippet;
		/** Show the disclosure arrow (default: when the row is a link). */
		chevron?: boolean;
		/** Swipe left to reveal these actions. */
		actions?: SwipeAction[];
		dimmed?: boolean;
		label?: string;
		testid?: string;
		/** Extra attributes for the row element (e.g. aria-pressed). */
		pressed?: boolean;
	}

	let {
		href,
		sheet = false,
		onclick,
		title,
		subtitle,
		leading,
		trailing,
		children,
		chevron,
		actions = [],
		dimmed = false,
		label,
		testid,
		pressed
	}: Props = $props();

	const ACTION_WIDTH = 76;
	const showChevron = $derived(chevron ?? Boolean(href));
	const interactive = $derived(Boolean(href || onclick));
	let offset = $state(0);
	let dragging = $state(false);
	let start: { x: number; y: number; offset: number } | null = null;
	let direction: 'h' | 'v' | null = null;
	let suppressClick = false;
	const maxOffset = $derived(actions.length * ACTION_WIDTH);

	function close() {
		offset = 0;
		if (closeOpenRow === close) closeOpenRow = null;
	}

	function onTouchStart(event: TouchEvent) {
		if (actions.length === 0) return;
		const touch = event.touches[0];
		start = { x: touch.clientX, y: touch.clientY, offset };
		direction = null;
		if (closeOpenRow && closeOpenRow !== close) closeOpenRow();
	}

	function onTouchMove(event: TouchEvent) {
		if (!start) return;
		const touch = event.touches[0];
		const dx = touch.clientX - start.x;
		const dy = touch.clientY - start.y;
		if (!direction) {
			if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
			direction = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
		}
		if (direction !== 'h') return;
		if (event.cancelable) event.preventDefault();
		dragging = true;
		const next = start.offset + dx;
		// rubber band beyond the actions
		offset = Math.max(Math.min(next, 0), -maxOffset - 40);
	}

	function onTouchEnd() {
		if (!start) return;
		if (direction === 'h') {
			suppressClick = true;
			setTimeout(() => (suppressClick = false), 50);
			const open = offset < -maxOffset / 2;
			offset = open ? -maxOffset : 0;
			if (open) closeOpenRow = close;
		}
		dragging = false;
		start = null;
	}

	function onRowClick(event: MouseEvent) {
		if (suppressClick || offset !== 0) {
			event.preventDefault();
			close();
			return;
		}
		if (href && sheet) sheetLink(event);
		else onclick?.();
	}

	function swipeHandlers(node: HTMLElement) {
		// non-passive, so a horizontal swipe does not scroll the page
		node.addEventListener('touchstart', onTouchStart, { passive: true });
		node.addEventListener('touchmove', onTouchMove, { passive: false });
		node.addEventListener('touchend', onTouchEnd);
		node.addEventListener('touchcancel', onTouchEnd);
		return () => {
			node.removeEventListener('touchstart', onTouchStart);
			node.removeEventListener('touchmove', onTouchMove);
			node.removeEventListener('touchend', onTouchEnd);
			node.removeEventListener('touchcancel', onTouchEnd);
		};
	}
</script>

{#snippet content()}
	{#if leading}<span class="flex items-center py-2.5 pr-3">{@render leading()}</span>{/if}
	<span class="row-sep flex min-h-row min-w-0 flex-1 items-center gap-3 py-2.5 pr-4">
		<span class="min-w-0 flex-1">
			{#if children}
				{@render children()}
			{:else}
				<span class="line-clamp-2 text-body break-words"><AmountText text={title ?? ''} /></span>
				{#if subtitle}<span class="line-clamp-2 text-subhead break-words text-muted"
						><AmountText text={subtitle} /></span
					>{/if}
			{/if}
		</span>
		{#if trailing}<span class="flex shrink-0 items-center text-right text-body"
				>{@render trailing()}</span
			>{/if}
		{#if showChevron}
			<Icon
				name="chevron"
				size={18}
				class="-mr-1 shrink-0 text-muted opacity-60 max-[350px]:hidden"
			/>
		{/if}
	</span>
{/snippet}

<li class="relative overflow-hidden" data-testid={testid} {@attach swipeHandlers}>
	{#if actions.length > 0}
		<!-- invisible while closed: the colours would shine through at the round corners -->
		<div
			class={[
				'absolute inset-y-0 right-0 flex transition-[visibility] duration-300',
				offset === 0 && 'invisible'
			]}
			aria-hidden={offset === 0}
		>
			{#each actions as action (action.label)}
				<button
					type="button"
					tabindex={offset === 0 ? -1 : 0}
					class={[
						'flex flex-col items-center justify-center gap-1 text-footnote font-semibold',
						action.tone === 'destructive'
							? 'bg-negative text-white'
							: action.tone === 'accent'
								? 'bg-accent-fill text-accent-fg'
								: 'bg-muted text-white'
					]}
					style:width={`${ACTION_WIDTH}px`}
					onclick={() => {
						close();
						action.run();
					}}
				>
					<Icon name={action.icon} size={22} />
					{action.label}
				</button>
			{/each}
		</div>
	{/if}
	<div
		class={[
			'relative bg-surface',
			!dragging && 'transition-transform duration-300 ease-ios',
			dimmed && 'opacity-60'
		]}
		style:transform={offset ? `translateX(${offset}px)` : undefined}
	>
		{#if href}
			<a
				{href}
				class="flex items-stretch row-press pl-4 text-fg"
				aria-label={label}
				onclick={onRowClick}
			>
				{@render content()}
			</a>
		{:else if interactive}
			<button
				type="button"
				class="flex w-full items-stretch row-press pl-4 text-left text-fg"
				aria-label={label}
				aria-pressed={pressed}
				onclick={onRowClick}
			>
				{@render content()}
			</button>
		{:else}
			<div class="flex items-stretch pl-4">{@render content()}</div>
		{/if}
	</div>
</li>
