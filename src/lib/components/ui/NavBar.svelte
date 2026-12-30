<script lang="ts" module>
	export interface TextButton {
		label: string;
		onclick: () => void;
		/** Filled in the app colour – for "Fertig", like iOS. */
		prominent?: boolean;
		testid?: string;
	}
</script>

<script lang="ts">
	import { t } from '#lib/i18n/ui/index.ts';
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import { browser } from '$app/env';
	import { page } from '$app/state';
	import { privacy } from '#lib/privacy.svelte.ts';
	import { goBack } from '#lib/ui/navigation.svelte.ts';
	import { toggleAmounts } from '#lib/ui/reveal.svelte.ts';
	import Icon from './Icon.svelte';
	import IconButton from './IconButton.svelte';

	interface Props {
		title: string;
		back?: { href: string; label: string };
		/** Large title below the bar that shrinks into the bar when scrolling. */
		large?: boolean;
		/**
		 * Pages that open with one big number: the bar shows this label at the left (e.g.
		 * "Nettovermögen") instead of a large title below; the title appears when scrolling.
		 */
		hero?: string;
		/** Show the eye that hides all amounts (privacy mode). */
		privacyToggle?: boolean;
		/** Opens the "⋯" menu. */
		onmenu?: () => void;
		/** Extra icon buttons on the right. */
		trailing?: Snippet;
		/** A word button ("Bearbeiten", "Fertig") as its own capsule left of the icon buttons. */
		textButton?: TextButton;
	}

	let {
		title,
		back,
		large = true,
		hero,
		privacyToggle = false,
		onmenu,
		trailing,
		textButton
	}: Props = $props();

	/** Mac: the sidebar leads to these pages, no way back to "Mehr" is needed. */
	const inSidebar = $derived(back?.href === '/mehr');
	let header: HTMLElement;
	/** Scrolled out of sight → the title moves into the bar. */
	let heading: HTMLElement | undefined = $state();
	let collapsed = $state(false);
	// Server render: from the cookie (page data); in the browser: the live state.
	const hidden = $derived(browser ? privacy.on : Boolean(page.data.privacy));

	onMount(() => {
		if (!heading) {
			collapsed = true;
			return;
		}
		const observer = new IntersectionObserver(([entry]) => (collapsed = !entry.isIntersecting), {
			rootMargin: `-${header.offsetHeight}px 0px 0px 0px`,
			threshold: 0
		});
		observer.observe(heading);
		return () => observer.disconnect();
	});
</script>

<header
	bind:this={header}
	class={[
		'pointer-events-none sticky top-0 z-30 pt-safe md:pt-2 [&_a]:pointer-events-auto [&_button]:pointer-events-auto'
	]}
	data-testid="navbar"
>
	<!-- No bar behind the glass buttons: content fades out towards the top edge (scroll edge
	     effect), so the title and the clock of the iPhone stay readable. -->
	<div
		class={[
			'absolute inset-x-0 top-0 -bottom-5 bg-linear-to-b from-bg from-55% via-bg/85 via-75% to-transparent transition-opacity duration-200',
			collapsed ? 'opacity-100' : 'opacity-0'
		]}
		aria-hidden="true"
	></div>
	<div
		class="relative grid h-navbar grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-1 px-1"
	>
		<div class="flex min-w-0 items-center">
			{#if back}
				<a
					href={back.href}
					aria-label={t.backTo(back.label)}
					title={back.label}
					class={[
						'press relative ml-1.5 flex size-11 shrink-0 items-center justify-center rounded-full glass text-fg',
						inSidebar && 'md:hidden'
					]}
					data-testid="back"
					onclick={(event) => {
						event.preventDefault();
						void goBack(back.href);
					}}
				>
					<Icon name="chevronLeft" size={28} class="-ml-0.5" />
				</a>
			{/if}
			{#if hero && (!back || inSidebar)}
				<p
					class={[
						back && 'max-md:hidden',
						'pl-4 text-headline whitespace-nowrap text-muted transition-opacity duration-200',
						collapsed ? 'opacity-0' : 'opacity-100'
					]}
				>
					{hero}
				</p>
			{/if}
		</div>
		{#if large || hero}
			<p
				class={[
					'pointer-events-none max-w-[60vw] truncate text-center text-headline transition-opacity duration-200',
					// with a back button there is no room for the label at the left: the title says it
					collapsed ? 'opacity-100' : hero && back ? inSidebar && 'md:opacity-0' : 'opacity-0'
				]}
				aria-hidden="true"
			>
				{title}
			</p>
		{:else}
			<h1 class="max-w-[60vw] truncate text-center text-headline">{title}</h1>
		{/if}
		<div class="flex min-w-0 items-center justify-end gap-2">
			{#if textButton}
				<!-- iOS 26: a word button is its own capsule, built like the icon capsule next to it. -->
				<div
					class={[
						'flex shrink-0 items-center rounded-full px-0.5',
						textButton.prominent ? 'glass-accent' : 'glass',
						!(trailing || privacyToggle || onmenu) && 'mr-1.5'
					]}
				>
					<button
						type="button"
						class={[
							'press relative flex h-tap items-center rounded-full px-3.5 text-body font-semibold',
							textButton.prominent ? 'text-accent-fg' : 'text-fg'
						]}
						data-testid={textButton.testid}
						onclick={textButton.onclick}
					>
						{textButton.label}
					</button>
				</div>
			{/if}
			<div
				class="mr-1.5 flex glass-swell items-center has-[*]:rounded-full has-[*]:glass has-[*]:px-0.5"
				data-testid="navbar-actions"
			>
				{@render trailing?.()}
				{#if privacyToggle}
					<IconButton
						icon={hidden ? 'eyeOff' : 'eye'}
						label={hidden ? t.showAmounts : t.hideAmounts}
						aria-pressed={hidden}
						data-testid="privacy-toggle"
						onclick={() => toggleAmounts(page.data)}
					/>
				{/if}
				{#if onmenu}
					<IconButton icon="more" label={t.moreActions} data-testid="menu" onclick={onmenu} />
				{/if}
			</div>
		</div>
	</div>
</header>
{#if hero}
	<h1 class="sr-only">{title}</h1>
	<div bind:this={heading} class="-mb-10 h-10" aria-hidden="true"></div>
{:else if large}
	<h1 bind:this={heading} class="px-4 pt-0.5 pb-3 text-large-title text-balance break-words">
		{title}
	</h1>
{/if}
