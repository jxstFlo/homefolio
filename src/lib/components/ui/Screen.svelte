<script lang="ts">
	import { APP_NAME } from '#lib/app-name.ts';
	import { t } from '#lib/i18n/ui/index.ts';
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { backTarget } from '#lib/ui/navigation.svelte.ts';
	import { pullToRefresh } from '#lib/ui/pull-to-refresh.ts';
	import { getSheetContext } from '#lib/ui/sheets.svelte.ts';
	import BackupNotice from '../BackupNotice.svelte';
	import OutboxBanner from '../OutboxBanner.svelte';
	import ActionSheet, { type Action } from './ActionSheet.svelte';
	import IconButton from './IconButton.svelte';
	import type { IconName } from './icons.ts';
	import NavBar, { type TextButton } from './NavBar.svelte';

	interface Props {
		title: string;
		/** Back button (pushed screens). Tab screens have none. */
		back?: { href: string; label: string };
		/** Secondary actions behind "⋯" (opens an action sheet). */
		menu?: Action[];
		/** Show the privacy eye. */
		privacy?: boolean;
		/** Pull down to refresh. */
		refresh?: boolean;
		/** Large title (default) or small title in the bar. */
		large?: boolean;
		/** Label of the big number the page opens with (instead of the large title), see NavBar. */
		hero?: string;
		/** Uses the width of a Mac window (pages with columns); default is one readable column. */
		wide?: boolean;
		/** Save button of a form page, at the bottom in the thumb zone (hides the tab bar). */
		action?: Snippet;
		/** Main action of a list page ("Konto hinzufügen"): round "+" button top right. */
		add?: { label: string; onclick: () => void; icon?: IconName };
		/** Extra icon buttons in the bar. */
		trailing?: Snippet;
		/** Word button ("Bearbeiten"/"Fertig") as its own capsule in the bar. */
		textButton?: TextButton;
		children: Snippet;
	}

	let {
		title,
		back,
		menu = [],
		privacy = false,
		refresh = false,
		large = true,
		hero,
		wide = false,
		action,
		add,
		trailing,
		textButton,
		children
	}: Props = $props();

	const sheet = getSheetContext();
	let menuOpen = $state(false);

	// Back target for the swipe from the left edge.
	$effect(() => {
		if (sheet) return;
		backTarget.href = back?.href ?? null;
		return () => {
			if (backTarget.href === back?.href) backTarget.href = null;
		};
	});

	// Pull to refresh (src/lib/ui/pull-to-refresh.ts): reloads only the data of the page.
	let pullIndicator = $state<HTMLElement>();
	let pullSpinner = $state<HTMLElement>();
	let refreshing = $state(false);

	onMount(() => {
		if (!refresh || sheet || !pullIndicator || !pullSpinner) return;
		return pullToRefresh({
			indicator: pullIndicator,
			spinner: pullSpinner,
			onrefresh: () => refreshAll(),
			onbusy: (busy) => (refreshing = busy)
		});
	});
</script>

{#snippet barButtons()}
	{@render trailing?.()}
	{#if add}
		<IconButton
			icon={add.icon ?? 'plus'}
			label={add.label}
			data-testid="screen-add"
			onclick={add.onclick}
		/>
	{/if}
{/snippet}

<svelte:head>
	<title>{title} · {APP_NAME}</title>
</svelte:head>

{#if sheet}
	<div
		class="sticky top-0 z-10 -mx-4 -mt-2 flex items-center gap-1 glass-sheet pt-1 pr-2 pb-2 pl-5"
	>
		<h2 class="line-clamp-2 min-w-0 flex-1 text-title3" data-testid="sheet-title">{title}</h2>
		{@render barButtons()}
		{#if menu.length > 0}
			<IconButton
				icon="more"
				label={t.moreActions}
				filled
				data-testid="menu"
				onclick={() => (menuOpen = true)}
			/>
		{/if}
		<IconButton
			icon="x"
			label={t.close}
			filled
			data-testid="sheet-close"
			onclick={() => void sheet.close()}
		/>
	</div>
	<div class="py-2">{@render children()}</div>
	{#if action}
		<div class="sticky -bottom-4 z-10 -mx-4 glass-sheet px-4 pt-2 pb-4">
			{@render action()}
		</div>
	{/if}
{:else}
	<NavBar
		{title}
		{back}
		{large}
		{hero}
		privacyToggle={privacy}
		{textButton}
		trailing={trailing || add ? barButtons : undefined}
		onmenu={menu.length > 0 ? () => (menuOpen = true) : undefined}
	/>
	{#if refresh}
		<!-- Pull indicator: fixed below the bar, moved only with transform/opacity. -->
		<div
			bind:this={pullIndicator}
			class="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+3.25rem)] z-30 flex justify-center opacity-0 will-change-transform md:hidden"
			aria-hidden="true"
			data-testid="pull-indicator"
		>
			<span class="flex size-10 items-center justify-center rounded-full glass">
				<span
					bind:this={pullSpinner}
					class="size-5 rounded-full border-[2.5px] border-separator border-t-accent"
				></span>
			</span>
		</div>
		<span class="sr-only" role="status">{refreshing ? t.refreshing : ''}</span>
	{/if}
	<!-- without a large title the content starts right below the bar: keep it clear of its fade -->
	<div class={['px-4 pb-6', !large && !hero && 'max-md:pt-2']} data-wide={wide || undefined}>
		<OutboxBanner />
		<!-- main screens only: a hint on every page would wear off -->
		{#if !back}<BackupNotice />{/if}
		{@render children()}
	</div>
	{#if action}
		<div class="h-[calc(var(--spacing-button)+1.25rem)] md:hidden" aria-hidden="true"></div>
		<!-- A form page: the action sits at the very bottom, the tab bar steps aside (app.css). -->
		<div
			class="fixed inset-x-0 bottom-0 z-20 glass-bar px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:bg-transparent md:px-4 md:pb-6 md:shadow-none md:backdrop-filter-none"
			data-testid="screen-action"
			data-form-screen
		>
			<div class="mx-auto max-w-[720px]">{@render action()}</div>
		</div>
	{/if}
{/if}

{#if menuOpen}
	<ActionSheet actions={menu} nested={Boolean(sheet)} onclose={() => (menuOpen = false)} />
{/if}
