<script lang="ts">
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t } from '#lib/i18n/backup/index.ts';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import type { BackupNotice } from '#lib/server/services/backup-watch.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import Icon from './ui/Icon.svelte';

	/** From the layout (src/routes/(app)/+layout.server.ts); missing on the sign-in pages. */
	const notice = $derived((page.data.backupNotice ?? null) as BackupNotice | null);
	let busy = $state(false);

	/** "Später": the monthly reminder comes back in a month. */
	async function later() {
		busy = true;
		try {
			const response = await fetch('/api/sicherung/spaeter', { method: 'POST' });
			if (!response.ok) throw new Error(String(response.status));
			await refreshAll();
			toast(t.remindInAMonth);
		} catch {
			toast(commonTexts.notWorked, { kind: 'error' });
		} finally {
			busy = false;
		}
	}
</script>

{#if notice}
	<section
		class="mb-4 flex items-stretch overflow-hidden rounded-xl bg-surface"
		aria-label={t.notice}
		data-testid="backup-notice"
	>
		<a
			href={notice.href}
			class="flex min-h-row min-w-0 flex-1 items-center gap-3 row-press py-2.5 pl-4 text-fg"
		>
			<Icon
				name={notice.kind === 'problem' ? 'alert' : 'archive'}
				size={22}
				class={['shrink-0', notice.kind === 'problem' ? 'text-negative' : 'text-accent'].join(' ')}
			/>
			<span class="min-w-0 flex-1 pr-2">
				<span class="block text-headline">{notice.title}</span>
				<span class="block text-subhead text-muted">{notice.text}</span>
			</span>
			{#if notice.kind === 'problem'}
				<Icon name="chevron" size={18} class="mr-3 shrink-0 text-muted opacity-60" />
			{/if}
		</a>
		{#if notice.kind === 'copy'}
			<button
				type="button"
				class="shrink-0 row-press px-4 text-subhead font-semibold text-accent disabled:opacity-50"
				disabled={busy}
				onclick={later}
			>
				{t.later}
			</button>
		{/if}
	</section>
{/if}
