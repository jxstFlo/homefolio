<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { browser, dev } from '$app/env';
	import { appIconPath } from '#lib/app-icon.ts';
	import { shownAccent } from '#lib/ui/accent-pick.svelte.ts';
	import { applyAccent } from '#lib/ui/accent.ts';
	import { followLanguage, trackLanguage } from '#lib/ui/language.ts';
	import { trackPresses } from '#lib/ui/press.ts';
	import { privacy } from '#lib/privacy.svelte.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const THEME_COLORS = { light: '#ffffff', dark: '#000000' } as const;

	// Offline support: start the service worker once the page is up and the browser is idle.
	onMount(() => {
		if (dev || !('serviceWorker' in navigator)) return;
		const timer = setTimeout(() => {
			navigator.serviceWorker.register('/service-worker.js').catch(() => {
				// Without it the app simply works online only.
			});
		}, 2500);
		return () => clearTimeout(timer);
	});

	onMount(() => trackPresses(document));
	onMount(() => trackLanguage(document));
	$effect(() => followLanguage(data.language));

	/* svelte-ignore state_referenced_locally */
	if (browser) privacy.on = data.privacy;

	// Keep <html data-theme> and the browser chrome colour in sync when the setting changes.
	$effect(() => {
		document.documentElement.dataset.theme = data.theme;
		const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
		const theme = data.theme;
		metas.forEach((meta, index) => {
			const byDevice = index === 0 ? THEME_COLORS.light : THEME_COLORS.dark;
			meta.content = theme === 'auto' ? byDevice : THEME_COLORS[theme];
		});
	});

	// The browser reads these when the app is added to the home screen or the Dock.
	$effect(() => {
		const icon = data.appIcon;
		const link = (rel: string) => document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)!;
		link('manifest').href = appIconPath(icon, 'manifest.webmanifest');
		link('icon').href = appIconPath(icon, 'favicon.svg');
		link('apple-touch-icon').href = appIconPath(icon, 'apple-touch-icon.png');
	});

	const accent = $derived(shownAccent(data.accent));
	$effect(() => applyAccent(accent));
</script>

{@render children()}
