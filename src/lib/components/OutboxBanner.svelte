<script lang="ts">
	import { t } from '#lib/i18n/bookings/index.ts';
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { formatDate } from '#lib/dates.ts';
	import { formatCents } from '#lib/money/index.ts';
	import {
		flushOutbox,
		listOutbox,
		OUTBOX_EVENT,
		removeFromOutbox,
		type OutboxEntry
	} from '#lib/offline/outbox.ts';
	import Icon from './ui/Icon.svelte';

	const RETRY_MS = 30_000;

	let entries = $state<OutboxEntry[]>([]);
	let online = $state(true);
	let sending = $state(false);

	async function refresh() {
		try {
			entries = await listOutbox();
		} catch {
			entries = [];
		}
	}

	async function send() {
		if (sending || !navigator.onLine) return;
		sending = true;
		try {
			const result = await flushOutbox();
			await refresh();
			if (result.sent > 0) await invalidateAll();
		} finally {
			sending = false;
		}
	}

	onMount(() => {
		online = navigator.onLine;
		const onOnline = () => {
			online = true;
			void send();
		};
		const onOffline = () => (online = false);
		const onChange = () => void refresh();
		// The server may be back without the device ever having been offline (restart, VPN).
		const retry = () => {
			if (document.visibilityState !== 'visible') return;
			if (entries.some((entry) => !entry.error)) void send();
		};
		const retrying = setInterval(retry, RETRY_MS);
		document.addEventListener('visibilitychange', retry);
		window.addEventListener('online', onOnline);
		window.addEventListener('offline', onOffline);
		window.addEventListener(OUTBOX_EVENT, onChange);
		void refresh().then(() => send());

		// Keep the pages for offline entry ready, even if they were not opened on this device yet.
		if (navigator.onLine && 'serviceWorker' in navigator) {
			void navigator.serviceWorker.ready.then((registration) =>
				registration.active?.postMessage({
					type: 'warm',
					urls: ['/', '/buchungen', '/buchungen/neu']
				})
			);
		}
		return () => {
			clearInterval(retrying);
			document.removeEventListener('visibilitychange', retry);
			window.removeEventListener('online', onOnline);
			window.removeEventListener('offline', onOffline);
			window.removeEventListener(OUTBOX_EVENT, onChange);
		};
	});
</script>

{#if !online || entries.length > 0}
	<section class="mb-4" aria-label={t.offlineStatus} data-testid="outbox">
		<div class="overflow-hidden rounded-xl bg-surface">
			<div class="flex min-h-row items-center gap-3 px-4 py-2.5">
				<Icon name={online ? 'clock' : 'alert'} size={22} class="shrink-0 text-warning" />
				<p class="flex-1 text-subhead">
					{#if !online}
						<strong>{t.offline}</strong> {t.offlineHint}
					{/if}
					{#if entries.length > 0}
						{t.waiting(entries.length)}
					{/if}
				</p>
				{#if online && entries.some((entry) => !entry.error)}
					<button
						type="button"
						class="press relative min-h-tap shrink-0 rounded-full bg-accent-soft px-3 text-subhead font-semibold text-accent disabled:opacity-50"
						onclick={send}
						disabled={sending}
					>
						{sending ? t.sending : t.sendNow}
					</button>
				{/if}
			</div>
			{#if entries.length > 0}
				<ul>
					{#each entries as entry (entry.id)}
						<li class="flex min-h-row items-center gap-3 py-2 pl-4 hairline-t">
							<span class="min-w-0 flex-1">
								<span class="block truncate text-body">{entry.label}</span>
								<span class="block text-subhead text-muted">
									{formatDate(entry.date)}
									{#if entry.error}<span class="text-negative">
											{t.notBooked(entry.error)}</span
										>{/if}
								</span>
							</span>
							<span class="amount text-body font-semibold">
								{formatCents(
									(entry.type === 'income' ? entry.amountCents : -entry.amountCents) as never,
									{ signed: true }
								)}
							</span>
							<button
								type="button"
								class="press relative flex size-tap shrink-0 items-center justify-center rounded-full text-muted"
								aria-label={t.discardWaiting(entry.label)}
								onclick={() => removeFromOutbox(entry.id)}
							>
								<Icon name="x" size={18} />
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</section>
{/if}
