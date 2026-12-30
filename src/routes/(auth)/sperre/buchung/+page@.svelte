<script lang="ts">
	import { APP_NAME } from '#lib/app-name.ts';
	import { t } from '#lib/i18n/lock/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as bookingTexts } from '#lib/i18n/bookings/index.ts';
	import { LOCK_PATH } from '#lib/app-lock.ts';
	import TransactionForm from '#lib/components/TransactionForm.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import SheetHost from '#lib/components/ui/SheetHost.svelte';
	import Toasts from '#lib/components/ui/Toasts.svelte';
	import { CONTROL_FILL } from '#lib/ui/type-color.ts';
	import type { PageProps } from './$types';

	// Offline booking behind the app lock: every booking goes into the offline queue and is sent
	// once the app is unlocked again. No existing data is shown here.
	let { data }: PageProps = $props();
	const formId = $props.id();
	/* svelte-ignore state_referenced_locally */
	let type = $state(data.values.type);
</script>

<svelte:head>
	<title>{bookingTexts.add} · {APP_NAME}</title>
</svelte:head>

<!-- privacy-exempt: only what is being typed here, and it has to be readable while typing -->
<main
	class="privacy-exempt mx-auto min-h-dvh w-full max-w-[720px] bg-bg"
	data-testid="locked-entry"
>
	<Screen title={bookingTexts.add} large={false}>
		<p class="px-4 pt-2 text-footnote text-muted">
			{t.entryHint}
		</p>
		<TransactionForm
			id={formId}
			values={data.values}
			accounts={data.accounts}
			categories={data.categories}
			quick
			offlineOnly
			bind:type
		/>
		<!-- full page load: the lock screen comes from the offline cache -->
		<a
			href={LOCK_PATH}
			data-sveltekit-reload
			class="mx-4 mt-6 flex min-h-tap items-center justify-center text-body text-accent"
			data-testid="locked-entry-back"
		>
			{t.backToLockScreen}
		</a>

		{#snippet action()}
			<div class="flex gap-3">
				<Button
					type="submit"
					form={formId}
					name="next"
					value="1"
					icon="check"
					class="flex-1 text-accent-fg"
					style={`background-color: ${CONTROL_FILL}`}
				>
					{commonTexts.save}
				</Button>
			</div>
		{/snippet}
	</Screen>
</main>
<SheetHost />
<Toasts />
