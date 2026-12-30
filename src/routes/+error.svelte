<script lang="ts">
	import { APP_NAME } from '#lib/app-name.ts';
	import { t } from '#lib/i18n/ui/index.ts';
	import { page } from '$app/state';
	import Button from '#lib/components/ui/Button.svelte';
</script>

<svelte:head>
	<title>{t.error.title} · {APP_NAME}</title>
</svelte:head>

<main
	class="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 pt-safe pb-safe text-center"
>
	<p class="amount text-amount-xl text-muted">{page.status}</p>
	<h1 class="mt-4 text-title2">
		{page.status === 404 ? t.error.notFound : t.error.failed}
	</h1>
	<p class="mt-2 text-body text-muted">
		{page.status === 404 ? t.error.notFoundHint : t.error.failedHint}
	</p>
	<div class="mt-8 w-full"><Button href="/">{t.error.toOverview}</Button></div>
</main>
