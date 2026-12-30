<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { navigating, page } from '$app/state';
	import { t } from '#lib/i18n/navigation/index.ts';
	import {
		isActive,
		isMoreActive,
		mobilePrimary,
		moreTab,
		NEW_TRANSACTION_HREF
	} from '#lib/navigation.ts';
	import { EDGE } from '#lib/ui/edge-swipe.ts';
	import { backTarget, setNextTransition } from '#lib/ui/navigation.svelte.ts';
	import { sheetLink } from '#lib/ui/sheets.svelte.ts';
	import {
		atRest,
		escaped,
		FOLLOW,
		GLIDE_SLOP,
		SETTLE,
		springStep,
		stretch,
		tabPosition
	} from '#lib/ui/tab-glide.ts';
	import Icon from './Icon.svelte';

	const tabs = [...mobilePrimary, moreTab];
	const path = $derived(page.url.pathname);
	const active = $derived(
		tabs.findIndex((item) =>
			item.href === moreTab.href ? isMoreActive(path) : isActive(item.href, path)
		)
	);
	/** The round "+" only belongs to the "Buchungen" tab: floating above the bar, over "Mehr". */
	const showAdd = $derived(isActive('/buchungen', path));

	/** The finger on the bar; `at` = position in tabs, `away` = too far off to open anything. */
	let finger = $state<{ at: number; away: boolean } | null>(null);
	/** The tab that was just chosen: the highlight waits there until its page is open. */
	let picked = $state<number | null>(null);
	/** Where the highlight belongs right now (-1 = the open page belongs to no tab). */
	const target = $derived(finger && !finger.away ? finger.at : (picked ?? active));

	let x = $state(untrack(() => Math.max(0, active)));
	let speed = $state(0);
	/** 0 = lies in the bar, 1 = lifted: larger and clear, like a drop of glass. */
	let lift = $state(0);

	$effect(() => {
		// Page is there (or was not left at all): the address decides again.
		if (picked === null || navigating.to) return;
		const timer = setTimeout(() => (picked = null), 400);
		return () => clearTimeout(timer);
	});

	let frame = 0;
	let last = 0;

	/** Moves the highlight a little further, until it has arrived. */
	function step(now: number) {
		const held = finger !== null;
		// the first frame after a rest has no predecessor
		const seconds = last ? Math.max(0, now - last) / 1000 : 1 / 60;
		last = now;
		const next = springStep({ x, v: speed }, target, seconds, held ? FOLLOW : SETTLE);
		// stays lifted on the way and sinks in when it arrives
		const high = held || Math.abs(target - next.x) > 0.3 ? 1 : 0;
		lift += (high - lift) * Math.min(1, seconds * (high ? 22 : 13));
		const arrived = target < 0 || (atRest(next, target) && Math.abs(high - lift) < 0.01);
		if (arrived) {
			if (target >= 0) x = target;
			speed = 0;
			lift = high;
			frame = last = 0;
			return;
		}
		x = next.x;
		speed = next.v;
		frame = requestAnimationFrame(step);
	}

	$effect(() => {
		// runs whenever the place or the finger changes
		void finger;
		const goal = target;
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			if (goal >= 0) x = Math.round(goal);
		} else frame ||= requestAnimationFrame(step);
	});

	onMount(() => () => cancelAnimationFrame(frame));

	/** One gesture for the whole bar: press, glide, lift. Links stay links for everything else. */
	function glide(row: HTMLElement) {
		let start: { id: number; x: number; y: number; tab: number; moved: boolean } | null = null;
		let ignoreClicksUntil = 0;

		const follow = (event: PointerEvent) => {
			const box = row.getBoundingClientRect();
			finger = {
				at: tabPosition(event.clientX, box.left, box.width, tabs.length),
				away: escaped(event.clientY, box.top, box.bottom)
			};
		};
		const down = (event: PointerEvent) => {
			// a new touch: from here on clicks belong to it, not to the last glide
			ignoreClicksUntil = 0;
			if (!event.isPrimary || event.button > 0 || event.metaKey || event.ctrlKey) return;
			// the strip at the left edge belongs to the swipe back
			if (event.pointerType === 'touch' && event.clientX <= EDGE && backTarget.href) return;
			follow(event);
			start = {
				id: event.pointerId,
				x: event.clientX,
				y: event.clientY,
				tab: Math.round(finger!.at),
				moved: false
			};
		};
		const move = (event: PointerEvent) => {
			if (event.pointerId !== start?.id) return;
			start.moved ||= Math.hypot(event.clientX - start.x, event.clientY - start.y) > GLIDE_SLOP;
			follow(event);
		};
		const up = (event: PointerEvent) => {
			if (event.pointerId !== start?.id) return;
			follow(event);
			const { at, away } = finger!;
			const tab = Math.round(at);
			// slipped over to the neighbour: the highlight is there, so that one opens
			const moved = start.moved || tab !== start.tab;
			start = null;
			finger = null;
			if (!away) picked = tab;
			// a plain tap: the browser clicks the link itself
			if (!moved) return;
			ignoreClicksUntil = performance.now() + 400;
			if (!away) row.querySelectorAll('a')[tab]?.click();
		};
		const cancel = (event: PointerEvent) => {
			if (event.pointerId !== start?.id) return;
			start = null;
			finger = null;
		};
		/** After a glide the browser may still click the link where the finger started. */
		const click = (event: MouseEvent) => {
			if (!event.isTrusted || performance.now() > ignoreClicksUntil) return;
			event.preventDefault();
			event.stopPropagation();
		};

		row.addEventListener('pointerdown', down);
		row.addEventListener('click', click, true);
		window.addEventListener('pointermove', move, { passive: true });
		window.addEventListener('pointerup', up);
		window.addEventListener('pointercancel', cancel);
		return () => {
			row.removeEventListener('pointerdown', down);
			row.removeEventListener('click', click, true);
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', up);
			window.removeEventListener('pointercancel', cancel);
		};
	}
</script>

<!-- Symbols and names; drawn twice, in the bar and (coloured, larger) inside the gliding glass. -->
{#snippet faces()}
	{#each tabs as item (item.href)}
		<span class="flex min-w-0 flex-col items-center justify-center gap-0.5">
			<Icon name={item.icon} size={27} />
			<span class="max-w-full truncate">{item.label}</span>
		</span>
	{/each}
{/snippet}

<!-- Floating glass capsule with the four tabs. Nothing lies behind it: the page scrolls on, clearly
     visible around and below the capsule. -->
<nav
	class="fixed inset-x-0 bottom-0 z-40 px-(--tabbar-side) pb-(--tabbar-gap) md:hidden"
	aria-label={t.main}
	data-testid="bottom-nav"
>
	<!-- The transition name sits on the glass itself: on a parent it would cut the glass off from
	     the page behind it, and the browser would blur nothing. -->
	<div
		class="relative h-tabbar rounded-full glass text-footnote font-medium tracking-tight [--glass-blur:10px]"
		style="view-transition-name: tabbar"
		style:--tabs={tabs.length}
		style:--tab-x={x}
		style:--tab-lift={lift}
		style:--tab-stretch={stretch(speed)}
	>
		<div class="absolute inset-1">
			<div class={['tab-faces', target >= 0 && 'tab-faces-cut']} aria-hidden="true">
				{@render faces()}
			</div>
			{#if target >= 0}
				<div class="tab-lens" aria-hidden="true" data-testid="tab-lens">
					<div class="tab-faces">{@render faces()}</div>
				</div>
			{/if}
			<!-- On top and invisible: the real links, always in place. Tabs change at once like in iOS;
			     a page transition would freeze the gliding glass. -->
			<div class="absolute inset-0 grid touch-none grid-cols-4" {@attach glide}>
				{#each tabs as item, index (item.href)}
					<a
						href={item.href}
						aria-label={item.label}
						aria-current={index === active ? 'page' : undefined}
						class="touch-none rounded-full"
						draggable="false"
						onclick={() => setNextTransition('none')}
					></a>
				{/each}
			</div>
		</div>
	</div>
</nav>

{#if showAdd}
	<!-- "Buchungen": round "+" at the lower right edge, just above the bar (over "Mehr"). -->
	<a
		href={NEW_TRANSACTION_HREF}
		aria-label={t.newBooking}
		class="press fixed right-(--tabbar-side) bottom-[calc(var(--tabbar-gap)+var(--spacing-tabbar)+0.75rem)] z-40 flex size-[58px] items-center justify-center rounded-full glass-accent text-accent-fg md:hidden"
		style="view-transition-name: new-booking"
		data-testid="new-booking"
		data-fab
		onclick={sheetLink}
	>
		<Icon name="plus" size={30} />
	</a>
{/if}
