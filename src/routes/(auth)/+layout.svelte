<script lang="ts">
	import { APP_NAME } from '#lib/app-name.ts';
	import Logo from '#lib/components/Logo.svelte';
	import Toasts from '#lib/components/ui/Toasts.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<main
	class="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 pt-[calc(env(safe-area-inset-top)+3rem)] pb-[calc(env(safe-area-inset-bottom)+1.5rem)]"
>
	<div class="mb-8 flex flex-col items-center gap-3">
		<Logo size={64} />
		<span class="text-title2">{APP_NAME}</span>
	</div>
	<div class="flex flex-1 flex-col">
		{@render children()}
	</div>
</main>
<Toasts />
