<script lang="ts">
	import { ACCOUNT_NAME, APP_NAME } from '#lib/app-name.ts';
	import { t } from '#lib/i18n/auth/index.ts';
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		passkeyMessage,
		passkeysSupported,
		SignedOutError,
		signInWithPasskey
	} from '#lib/ui/passkeys.ts';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let submitting = $state(false);
	let canUsePasskey = $state(false);
	let passkeyError = $state<string | null>(null);

	onMount(() => (canUsePasskey = passkeysSupported()));

	async function usePasskey() {
		passkeyError = null;
		try {
			const target = await signInWithPasskey(page.url.searchParams.get('redirectTo'));
			await goto(target, { invalidateAll: true } as never);
		} catch (error) {
			// the password was removed on the server: on to the page for a new one
			if (error instanceof SignedOutError) return location.replace('/');
			passkeyError = passkeyMessage(error);
		}
	}
</script>

<svelte:head>
	<title>{t.signIn} · {APP_NAME}</title>
</svelte:head>

<form
	method="POST"
	class="flex flex-1 flex-col"
	use:enhance={() => {
		submitting = true;
		return async ({ update }) => {
			await update();
			submitting = false;
		};
	}}
>
	<h1 class="mb-6 text-center text-large-title">{t.signIn}</h1>
	{#if page.url.searchParams.has('wiederhergestellt')}
		<p class="mb-4 rounded-md bg-surface p-4 text-subhead text-positive" role="status">
			{t.restored}
		</p>
	{/if}

	<!-- Helps password managers to store the entry under a recognisable name. -->
	<input
		type="text"
		name="username"
		value={ACCOUNT_NAME}
		autocomplete="username"
		class="hidden"
		readonly
	/>

	<List footer={t.staysSignedIn}>
		<TextField
			id="password"
			label={t.password}
			name="password"
			type="password"
			autocomplete="current-password"
			required
			autofocus
			error={form?.error}
		/>
	</List>

	{#if passkeyError}
		<p class="mt-3 px-4 text-footnote text-negative" role="alert">{passkeyError}</p>
	{/if}

	<div class="mt-auto space-y-2 pt-8">
		{#if canUsePasskey && data.hasPasskeys}
			<Button icon="key" onclick={usePasskey} data-testid="passkey-login">
				{t.signInWithFaceId}
			</Button>
		{/if}
		<Button
			type="submit"
			variant={canUsePasskey && data.hasPasskeys ? 'secondary' : 'primary'}
			disabled={submitting}
		>
			{submitting ? t.signingIn : t.signIn}
		</Button>
	</div>
</form>
