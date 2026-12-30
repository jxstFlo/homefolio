<script lang="ts">
	import { t } from '#lib/i18n/ui/index.ts';
	import Skeleton from './Skeleton.svelte';
</script>

<div
	class="px-4 pt-[calc(env(safe-area-inset-top)+var(--spacing-navbar))]"
	data-testid="screen-skeleton"
	aria-busy="true"
>
	<span class="sr-only">{t.loading}</span>
	<Skeleton class="mt-1 mb-6 h-9 w-48" />
	<div class="mb-8 rounded-xl bg-surface p-4">
		<Skeleton class="mb-3 h-4 w-28" />
		<Skeleton class="h-8 w-44" />
	</div>
	<div class="overflow-hidden rounded-md bg-surface">
		{#each [0, 1, 2, 3, 4, 5] as row (row)}
			<div class="flex min-h-row items-center gap-3 px-4 py-2.5">
				<Skeleton class="size-9 shrink-0 rounded-full" />
				<span class="flex-1 space-y-2">
					<Skeleton class="h-4 w-3/5" />
					<Skeleton class="h-3.5 w-2/5" />
				</span>
				<Skeleton class="h-4 w-16" />
			</div>
		{/each}
	</div>
</div>
