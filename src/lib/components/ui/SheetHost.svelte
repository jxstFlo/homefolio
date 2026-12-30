<script lang="ts">
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import { historyBack, setSheetContext, sheetLoader } from '#lib/ui/sheets.svelte.ts';
	import Sheet from './Sheet.svelte';
	import Skeleton from './Skeleton.svelte';

	// Shows the form route that was opened with openSheet() on top of the current screen.
	const current = $derived(page.state.sheet);
	const loader = $derived(sheetLoader(page.shallow?.route?.id));
	let hidden = $state(false);
	let form = $state<unknown>(undefined);
	let closing = false;

	$effect(() => {
		// a new sheet starts visible and without old messages
		void current?.href;
		hidden = false;
		form = current?.form;
		closing = false;
	});

	async function close() {
		if (closing || !page.state.sheet) return;
		closing = true;
		await historyBack();
		// SvelteKit handles the history step asynchronously; reload data only afterwards.
		for (let i = 0; i < 60 && page.state.sheet; i++) {
			await new Promise((resolve) => requestAnimationFrame(resolve));
		}
		await tick();
	}

	setSheetContext({
		hide: () => (hidden = true),
		show: (next?: unknown) => {
			form = next;
			hidden = false;
		},
		close,
		get baseUrl() {
			return new URL(page.url.href);
		}
	});
</script>

{#if current && loader}
	{#key current.href}
		<Sheet size="large" {hidden} onclose={close} testid="form-sheet">
			{#await loader()}
				<div class="space-y-4 pt-2" aria-busy="true">
					<Skeleton class="h-7 w-40" />
					<Skeleton class="h-14 w-full" />
					<Skeleton class="h-14 w-full" />
				</div>
			{:then module}
				<module.default data={current.data} {form} />
			{/await}
		</Sheet>
	{/key}
{/if}
