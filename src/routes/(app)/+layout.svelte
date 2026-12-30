<script lang="ts">
	import { t } from '#lib/i18n/navigation/index.ts';
	import { onMount } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import RevealSheet from '#lib/components/RevealSheet.svelte';
	import ScreenSkeleton from '#lib/components/ui/ScreenSkeleton.svelte';
	import SheetHost from '#lib/components/ui/SheetHost.svelte';
	import Sidebar from '#lib/components/ui/Sidebar.svelte';
	import TabBar from '#lib/components/ui/TabBar.svelte';
	import Toasts from '#lib/components/ui/Toasts.svelte';
	import { edgeSwipe, isIosBrowserTab } from '#lib/ui/edge-swipe.ts';
	import { topOverlay } from '#lib/ui/overlays.ts';
	import { readFlash, withoutFlash } from '#lib/ui/flash.ts';
	import { setupAppLock } from '#lib/ui/app-lock.ts';
	import { forgetOpenPages, hideInBackground, rememberOpenPages } from '#lib/ui/reveal.svelte.ts';
	import { updateAppBadge } from '#lib/ui/push.ts';
	import { showFlash } from '#lib/ui/flash-toast.ts';
	import { backTarget, goBack, setupNavigation } from '#lib/ui/navigation.svelte.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	// Number on the app icon: bookings that wait for confirmation.
	$effect(() => updateAppBadge(data.pendingCount));
	let content: HTMLElement;

	setupNavigation();

	// Face ID lock: cover in the background, lock after the chosen time (src/lib/ui/app-lock.ts).
	$effect(() => setupAppLock(data.lockAfter));

	// Opens in privacy mode: coming back from another app is opening it, also while it is unlocked.
	$effect(() => {
		if (!data.openPrivate) return void rememberOpenPages();
		void forgetOpenPages();
		return hideInBackground();
	});

	// "?ok=…" after saving → toast, then tidy up the address.
	afterNavigate((navigation) => {
		if (navigation.shallow) return;
		const current = new URL(location.href);
		const flash = readFlash(current);
		if (!flash) return;
		showFlash(flash);
		const clean = withoutFlash(current);
		void goto(clean.pathname + clean.search, { replace: true, shallow: true, state: page.state });
	});

	// Skeleton instead of a frozen screen when the next page takes a moment to load.
	let slow = $state(false);
	$effect(() => {
		if (!navigating.to || navigating.to.url.pathname === page.url.pathname) {
			slow = false;
			return;
		}
		const timer = setTimeout(() => (slow = true), 300);
		return () => clearTimeout(timer);
	});

	onMount(() => {
		// Gestures and sheets work from here on (also a signal for the E2E tests).
		document.documentElement.dataset.ready = '1';
		const pagesByBrowser = isIosBrowserTab();
		return edgeSwipe(() => {
			const overlay = topOverlay();
			if (overlay) return { element: overlay.element, overlay: true, finish: overlay.close };
			const href = backTarget.href;
			if (!href || pagesByBrowser) return null;
			return { element: content, overlay: false, finish: () => goBack(href, 'none') };
		});
	});
</script>

<a
	href="#inhalt"
	class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
>
	{t.skipToContent}
</a>

<Sidebar />

<!-- clip: a page that is swiped aside must not make the screen wider -->
<div class="overflow-x-clip md:pl-64">
	<main
		bind:this={content}
		id="inhalt"
		class="mx-auto min-h-dvh w-full max-w-[720px] bg-bg pb-[calc(var(--tabbar-gap)+var(--spacing-tabbar)+1.5rem)] has-[[data-wide]]:max-w-[1240px] md:pb-10"
	>
		{#if slow}
			<ScreenSkeleton />
		{:else}
			{@render children()}
		{/if}
	</main>
</div>

<TabBar />
<SheetHost />
<RevealSheet />
<Toasts />
