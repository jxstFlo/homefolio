<script lang="ts">
	import { t } from '#lib/i18n/ui/index.ts';
	import { dismissToast, toasts } from '#lib/ui/toast.svelte.ts';
	import Icon from './Icon.svelte';
</script>

<div
	data-toasts
	class="pointer-events-none fixed inset-x-0 bottom-[calc(var(--tabbar-gap)+var(--spacing-tabbar)+0.75rem)] z-70 flex flex-col items-center gap-2 px-4 md:bottom-6"
	aria-live="polite"
>
	{#each toasts as entry (entry.id)}
		<div
			class="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-lg bg-fg py-2 pr-2 pl-4 text-bg shadow-float"
			role={entry.kind === 'error' ? 'alert' : 'status'}
			data-testid="toast"
		>
			<Icon
				name={entry.kind === 'error' ? 'alert' : entry.kind === 'ok' ? 'check' : 'clock'}
				size={20}
				class={entry.kind === 'error' ? 'text-negative' : 'text-positive'}
			/>
			<span class="min-h-tap min-w-0 flex-1 py-[11px] text-subhead">{entry.text}</span>
			{#if entry.action}
				<button
					type="button"
					class="press relative min-h-tap shrink-0 rounded-full px-3 text-subhead font-semibold text-accent-soft [--press-light:rgb(128_128_128/0.35)]"
					onclick={() => {
						dismissToast(entry.id);
						void entry.action?.run();
					}}
				>
					{entry.action.label}
				</button>
			{:else}
				<button
					type="button"
					class="press relative flex size-tap shrink-0 items-center justify-center rounded-full opacity-70 [--press-light:rgb(128_128_128/0.35)]"
					aria-label={t.closeMessage}
					onclick={() => dismissToast(entry.id)}
				>
					<Icon name="x" size={18} />
				</button>
			{/if}
		</div>
	{/each}
</div>
