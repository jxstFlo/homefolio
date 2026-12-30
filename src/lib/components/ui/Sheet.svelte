<script lang="ts">
	import { t } from '#lib/i18n/ui/index.ts';
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import { applyAction } from '$app/forms';
	import { addOverlay, topOverlay } from '#lib/ui/overlays.ts';
	import { setSheetContext } from '#lib/ui/sheets.svelte.ts';
	import IconButton from './IconButton.svelte';

	interface Props {
		/** Called when the user wants to close (swipe down, backdrop, close button, Escape). */
		onclose: () => void;
		/** Title in the sheet header. */
		title?: string;
		/** Hidden for a moment (optimistic save) – stays mounted, slides out. */
		hidden?: boolean;
		/** `auto` = as high as the content; `large` = almost full screen (forms). */
		size?: 'auto' | 'large';
		/** Sticky area at the bottom (Save button). */
		footer?: Snippet;
		/** Own header instead of title + close button. */
		header?: Snippet;
		/** Stacked above another sheet. */
		nested?: boolean;
		/**
		 * The sheet holds a form of the current page: saving hides it right away and the server's
		 * messages bring it back (see src/lib/ui/forms.ts).
		 */
		formSheet?: boolean;
		/** Content and footer float as separate pieces of glass instead of one sheet (menus). */
		floating?: boolean;
		testid?: string;
		children: Snippet;
	}

	let {
		onclose,
		title,
		hidden = false,
		size = 'auto',
		footer,
		header,
		nested = false,
		formSheet = false,
		floating = false,
		testid,
		children
	}: Props = $props();

	const id = $props.id();
	let panel: HTMLDivElement;
	let body: HTMLDivElement;
	let shown = $state(false);
	let drag = $state(0);
	let dragging = $state(false);
	let keyboard = $state(0);
	let viewport = $state(0);
	let start: { y: number; time: number; fromBody: boolean } | null = null;
	let closing = false;
	let openedAt = 0;
	let removeOverlay: (() => void) | undefined;

	let hiddenBySave = $state(false);
	const visible = $derived(shown && !hidden && !hiddenBySave);

	/* svelte-ignore state_referenced_locally */
	if (formSheet) {
		setSheetContext({
			hide: () => (hiddenBySave = true),
			show: (form?: unknown) => {
				if (form !== undefined) {
					void applyAction({
						type: 'failure',
						status: 400,
						data: form as Record<string, unknown>,
						location: location.href
					});
				}
				hiddenBySave = false;
			},
			close: async () => onclose(),
			get baseUrl() {
				return new URL(location.href);
			}
		});
	}

	function requestClose() {
		if (closing) return;
		closing = true;
		shown = false;
		removeOverlay?.(); // sliding out: the sheet below is the topmost one from now on
		setTimeout(onclose, 260);
	}

	/** The second tap of a double tap lands beside the sheet that is just sliding in. */
	const DOUBLE_TAP_MS = 350;

	function onBackdrop() {
		if (performance.now() - openedAt > DOUBLE_TAP_MS) requestClose();
	}

	// Keep the sheet above the on-screen keyboard (iOS does not resize the page for it).
	function trackViewport() {
		const vv = window.visualViewport;
		if (!vv) return;
		viewport = vv.height;
		keyboard = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
	}

	onMount(() => {
		openedAt = performance.now();
		requestAnimationFrame(() => (shown = true));
		trackViewport();
		const vv = window.visualViewport;
		vv?.addEventListener('resize', trackViewport);
		vv?.addEventListener('scroll', trackViewport);
		const root = document.documentElement;
		const previous = root.style.overflow;
		root.style.overflow = 'hidden';
		panel.focus({ preventScroll: true });
		removeOverlay = addOverlay({ element: panel, close: requestClose });
		return () => {
			removeOverlay?.();
			vv?.removeEventListener('resize', trackViewport);
			vv?.removeEventListener('scroll', trackViewport);
			if (!nested) root.style.overflow = previous;
		};
	});

	$effect(() => {
		// reopened after an optimistic hide
		if (!hidden) closing = false;
	});

	function onFocusIn(event: FocusEvent) {
		const target = event.target as HTMLElement;
		// `inputmode="none"`: no keyboard comes, the form shows its own keys (TransactionForm)
		if (!target.matches('input, textarea') || target.matches('[inputmode="none"]')) return;
		// wait for the keyboard, then bring the field into view
		setTimeout(() => target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 320);
	}

	function onTouchStart(event: TouchEvent) {
		const fromBody = body.contains(event.target as Node);
		// inside the scrolling content only when it is scrolled to the top
		if (fromBody && body.scrollTop > 0) return;
		start = { y: event.touches[0].clientY, time: performance.now(), fromBody };
	}

	function onTouchMove(event: TouchEvent) {
		if (!start) return;
		const dy = event.touches[0].clientY - start.y;
		if (dy <= 0) {
			if (dragging) drag = 0;
			if (start.fromBody) start = null; // normal scrolling up
			return;
		}
		if (event.cancelable) event.preventDefault();
		dragging = true;
		drag = dy;
	}

	function onTouchEnd() {
		if (!start) return;
		const velocity = drag / Math.max(1, performance.now() - start.time);
		const height = panel.getBoundingClientRect().height;
		if (dragging && (drag > Math.min(140, height * 0.3) || velocity > 0.6)) requestClose();
		drag = 0;
		dragging = false;
		start = null;
	}

	function dragHandlers(node: HTMLElement) {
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

<svelte:window
	onkeydown={(event) => {
		// Every open sheet listens: only the topmost one closes, once per key press.
		if (event.key !== 'Escape' || event.defaultPrevented || !visible) return;
		if (topOverlay()?.element !== panel) return;
		event.preventDefault();
		requestClose();
	}}
/>

<div class={['fixed inset-0', nested ? 'z-60' : 'z-50']} data-testid={testid}>
	<button
		type="button"
		class={[
			'absolute inset-0 h-full w-full cursor-default bg-scrim transition-opacity duration-300',
			visible ? 'opacity-100' : 'pointer-events-none opacity-0'
		]}
		aria-label={t.close}
		tabindex="-1"
		onclick={onBackdrop}
	></button>
	<div
		bind:this={panel}
		role="dialog"
		aria-modal="true"
		aria-labelledby={title ? `${id}-title` : undefined}
		aria-hidden={!visible}
		tabindex="-1"
		class={[
			'absolute inset-x-0 mx-auto flex max-w-lg flex-col outline-none',
			// a floating menu: this is only the frame around its parts of glass – no shadow of its own,
			// and a tap on it goes to the backdrop behind it
			floating
				? 'pointer-events-none px-3 shadow-none! *:pointer-events-auto md:max-w-md'
				: 'sheet-surface overflow-hidden rounded-t-sheet glass-sheet shadow-float',
			'bottom-(--kb) md:top-(--gap) md:bottom-auto md:max-h-[calc(100dvh-2*var(--gap))]! md:w-[min(32rem,calc(100%-2rem))] md:rounded-sheet',
			size === 'large' && 'h-[calc(var(--sheet-max)-0.5rem)] md:h-auto',
			!dragging && 'transition-transform duration-300 ease-ios'
		]}
		style:--kb={`${keyboard}px`}
		style:--gap="clamp(1rem, 50dvh - 22rem, 10dvh)"
		style:--sheet-max={viewport
			? `calc(${viewport}px - env(safe-area-inset-top) - 0.5rem)`
			: 'calc(100dvh - env(safe-area-inset-top) - 0.5rem)'}
		style:max-height="var(--sheet-max)"
		style:transform={visible ? `translateY(${drag}px)` : 'translateY(calc(100% + 2rem))'}
		onfocusin={onFocusIn}
		{@attach dragHandlers}
	>
		{#if !floating}
			<div class="flex shrink-0 justify-center pt-2 pb-1" aria-hidden="true">
				<span class="h-[5px] w-9 rounded-full bg-muted/40"></span>
			</div>
		{/if}
		{#if header}
			{@render header()}
		{:else if title}
			<header class="flex shrink-0 items-center gap-2 pr-2 pl-5">
				<h2 id={`${id}-title`} class="min-w-0 flex-1 truncate text-title3">{title}</h2>
				<IconButton icon="x" label={t.close} filled onclick={requestClose} />
			</header>
		{/if}
		<div
			bind:this={body}
			class={[
				'min-h-0 flex-1 overflow-y-auto overscroll-contain',
				floating ? 'rounded-sheet glass-menu' : 'px-4 pt-2 pb-4'
			]}
		>
			{@render children()}
		</div>
		{#if footer}
			<div
				class={[
					'shrink-0',
					floating
						? 'pointer-events-none! pt-2.5 pb-(--tabbar-gap) *:pointer-events-auto'
						: 'px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]'
				]}
				style:padding-bottom={keyboard > 0 ? '0.75rem' : undefined}
			>
				{@render footer()}
			</div>
		{:else}
			<div class="shrink-0 pb-[env(safe-area-inset-bottom)]"></div>
		{/if}
	</div>
</div>
