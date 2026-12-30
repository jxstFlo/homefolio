<script lang="ts">
	import { ACCOUNT_NAME, APP_NAME } from '#lib/app-name.ts';
	import { t } from '#lib/i18n/auth/index.ts';
	import { enhance } from '$app/forms';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { PASSWORD_MIN_LENGTH } from '#lib/validation/limits.ts';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
	let submitting = $state(false);
</script>

<svelte:head>
	<title>{t.setUp} · {APP_NAME}</title>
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
	<h1 class="text-center text-large-title">{t.welcome}</h1>
	<p class="mt-2 mb-6 text-center text-body text-muted">
		{t.welcomeHint}
	</p>

	<!-- Helps password managers to store the entry under a recognisable name. -->
	<input
		type="text"
		name="username"
		value={ACCOUNT_NAME}
		autocomplete="username"
		class="hidden"
		readonly
	/>

	<List footer={t.atLeast(PASSWORD_MIN_LENGTH)}>
		<TextField
			id="password"
			label={t.password}
			name="password"
			type="password"
			autocomplete="new-password"
			minlength={PASSWORD_MIN_LENGTH}
			required
			error={form?.errors?.password}
		/>
		<TextField
			id="passwordConfirm"
			label={t.repeatPassword}
			name="passwordConfirm"
			type="password"
			autocomplete="new-password"
			required
			error={form?.errors?.passwordConfirm}
		/>
	</List>

	<div class="mt-auto pt-8">
		<Button type="submit" disabled={submitting}>
			{submitting ? t.settingUp : t.setPassword}
		</Button>
	</div>
</form>
