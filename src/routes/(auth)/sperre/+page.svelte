<script lang="ts">
	import { ACCOUNT_NAME, APP_NAME } from '#lib/app-name.ts';
	import { t } from '#lib/i18n/lock/index.ts';
	import { t as authTexts } from '#lib/i18n/auth/index.ts';
	import { t as bookingsTexts } from '#lib/i18n/bookings/index.ts';
	import { t as feedbackTexts } from '#lib/i18n/feedback/index.ts';
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { LOCKED_ENTRY_PATH } from '#lib/app-lock.ts';
	import Button from '#lib/components/ui/Button.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import List from '#lib/components/ui/List.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import {
		passkeyMessage,
		passkeysSupported,
		SignedOutError,
		unlockWithPasskey
	} from '#lib/ui/passkeys.ts';
	import { safeRedirectTarget } from '#lib/validation/redirect.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let online = $state(true);
	let canUsePasskey = $state(false);
	let showPassword = $state(false);
	let busy = $state(false);
	let error = $state<string | null>(null);
	const redirectTo = $derived(page.url.searchParams.get('redirectTo'));
	const faceId = $derived(canUsePasskey && data.hasPasskeys);

	function leave(target: string) {
		// A fresh start of the app behind the lock: nothing from before stays in memory.
		location.replace(target);
	}

	async function useFaceId() {
		if (busy) return;
		busy = true;
		error = null;
		try {
			leave(await unlockWithPasskey(redirectTo));
		} catch (e) {
			// the server shows the sign-in, or the set-up when the password was removed
			if (e instanceof SignedOutError) return leave(safeRedirectTarget(redirectTo));
			error = passkeyMessage(e);
		} finally {
			busy = false;
		}
	}

	onMount(() => {
		online = navigator.onLine;
		canUsePasskey = passkeysSupported();
		const update = () => (online = navigator.onLine);
		window.addEventListener('online', update);
		window.addEventListener('offline', update);
		void (async () => {
			try {
				const response = await fetch('/api/sperre/fortsetzen', { method: 'POST' });
				const state = (await response.json()) as { locked?: boolean };
				// opened by mistake while unlocked: straight back
				if (response.ok && state.locked === false) return leave(safeRedirectTarget(redirectTo));
			} catch {
				online = false;
				return;
			}
			// Face ID right away where Safari allows it without a tap; otherwise the big button.
			if (faceId) void useFaceId();
		})();
		return () => {
			window.removeEventListener('online', update);
			window.removeEventListener('offline', update);
		};
	});
</script>

<svelte:head>
	<title>{feedbackTexts.locked} · {APP_NAME}</title>
</svelte:head>

<div class="flex flex-1 flex-col" data-testid="lock-screen">
	<div class="flex flex-col items-center gap-2 text-center">
		<span class="flex size-14 items-center justify-center rounded-full glass text-accent">
			<Icon name="lock" size={28} />
		</span>
		<h1 class="mt-2 text-title1">{feedbackTexts.locked}</h1>
		{#if online}
			<p class="text-callout text-muted">{t.unlockHint}</p>
		{:else}
			<p class="text-callout text-muted" data-testid="lock-offline">
				{t.offlineHint}
			</p>
		{/if}
	</div>

	{#if online && showPassword}
		<form
			method="POST"
			action={`?/password${redirectTo ? `&redirectTo=${encodeURIComponent(redirectTo)}` : ''}`}
			class="mt-8"
			use:enhance={() => {
				busy = true;
				return async ({ result, update }) => {
					busy = false;
					if (result.type === 'redirect') return leave(result.location);
					await update();
				};
			}}
		>
			<input
				type="text"
				name="username"
				value={ACCOUNT_NAME}
				autocomplete="username"
				hidden
				readonly
			/>
			<List>
				<TextField
					id="unlock-password"
					label={authTexts.password}
					name="password"
					type="password"
					autocomplete="current-password"
					required
					autofocus
					error={form?.error}
				/>
			</List>
			<div class="mt-4">
				<Button type="submit" disabled={busy}>{t.unlock}</Button>
			</div>
		</form>
	{/if}

	{#if error}
		<p class="mt-4 px-4 text-center text-footnote text-negative" role="alert">{error}</p>
	{/if}

	<div class="mt-auto space-y-3 pt-8">
		{#if !online}
			<a
				href={LOCKED_ENTRY_PATH}
				data-sveltekit-reload
				class="press relative flex min-h-button w-full items-center justify-center gap-2 rounded-full glass-accent text-headline text-accent-fg press-wide"
				data-testid="lock-offline-entry"
			>
				<Icon name="plus" size={22} />
				{bookingsTexts.add}
			</a>
		{:else}
			{#if faceId}
				<button
					type="button"
					class="press relative flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-full glass-accent text-headline text-accent-fg press-wide disabled:opacity-60"
					disabled={busy}
					onclick={useFaceId}
					data-testid="unlock-face-id"
				>
					<Icon name="faceId" size={26} />
					{t.unlockWithFaceId}
				</button>
			{/if}
			{#if !showPassword}
				<Button
					variant={faceId ? 'plain' : 'primary'}
					icon="key"
					onclick={() => (showPassword = true)}
					data-testid="unlock-password"
				>
					{t.unlockWithPassword}
				</Button>
			{/if}
		{/if}
		{#if online}
			<form method="POST" action="/logout" class="text-center">
				<button
					type="submit"
					class="press relative min-h-tap rounded-full px-4 text-subhead text-muted"
					>{authTexts.signOut}</button
				>
			</form>
		{/if}
	</div>
</div>
