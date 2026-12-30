<script lang="ts">
	import { ACCOUNT_NAME } from '#lib/app-name.ts';
	import { t } from '#lib/i18n/lock/index.ts';
	import { t as feedbackTexts } from '#lib/i18n/feedback/index.ts';
	import { t as authTexts } from '#lib/i18n/auth/index.ts';
	import { t as reportsTexts } from '#lib/i18n/reports/index.ts';
	import { enhance } from '$app/forms';
	import { LOCK_PATH } from '#lib/app-lock.ts';
	import { cancelReveal, reveal, revealed, revealWithFaceId } from '#lib/ui/reveal.svelte.ts';
	import Button from './ui/Button.svelte';
	import List from './ui/List.svelte';
	import Sheet from './ui/Sheet.svelte';
	import TextField from './ui/TextField.svelte';
</script>

<!-- "Beträge anzeigen" without Face ID: the password, checked like on the lock screen. -->
{#if reveal.open}
	<Sheet title={t.showAmounts} onclose={cancelReveal} testid="reveal-sheet">
		<form
			id="reveal-form"
			method="POST"
			action={`${LOCK_PATH}?/password`}
			use:enhance={() => {
				reveal.busy = true;
				reveal.error = undefined;
				return ({ result }) => {
					reveal.busy = false;
					// the lock screen would go on to a page, here only the amounts appear
					if (result.type === 'redirect' && result.location === '/') revealed();
					else if (result.type === 'redirect') location.assign(result.location);
					else if (result.type === 'failure') reveal.error = String(result.data?.error);
					else reveal.error = feedbackTexts.failed;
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
			<List footer={reveal.faceId ? undefined : t.fasterWithFaceId}>
				<TextField
					label={authTexts.password}
					name="password"
					type="password"
					autocomplete="current-password"
					required
					error={reveal.error}
				/>
			</List>
		</form>
		{#snippet footer()}
			<div class="space-y-2">
				<Button type="submit" form="reveal-form" disabled={reveal.busy}>{reportsTexts.show}</Button>
				{#if reveal.faceId}
					<Button variant="plain" icon="faceId" disabled={reveal.busy} onclick={revealWithFaceId}>
						{t.showWithFaceId}
					</Button>
				{/if}
			</div>
		{/snippet}
	</Sheet>
{/if}
