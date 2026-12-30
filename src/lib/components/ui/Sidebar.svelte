<script lang="ts">
	import { APP_NAME } from '#lib/app-name.ts';
	import { page } from '$app/state';
	import { t } from '#lib/i18n/navigation/index.ts';
	import { isActive, mainNavigation, NEW_TRANSACTION_HREF } from '#lib/navigation.ts';
	import { setNextTransition } from '#lib/ui/navigation.svelte.ts';
	import { sheetLink } from '#lib/ui/sheets.svelte.ts';
	import Icon from './Icon.svelte';
	import Logo from '../Logo.svelte';

	const FIRST_RARE = mainNavigation.findIndex((item) => item.href === '/kategorien');
</script>

<!-- Mac and large screens only; the phone uses the tab bar. -->
<aside
	class="fixed inset-y-3 left-3 z-20 hidden w-[228px] flex-col overflow-y-auto rounded-sheet glass md:flex"
	style="view-transition-name: sidebar"
	data-testid="sidebar"
>
	<a href="/" class="flex items-center gap-3 px-5 pt-5 pb-4">
		<Logo size={32} />
		<span class="text-title3">{APP_NAME}</span>
	</a>

	<div class="px-3 pb-3">
		<a
			href={NEW_TRANSACTION_HREF}
			class="press relative flex min-h-tap w-full items-center justify-center gap-2 rounded-full glass-accent text-headline text-accent-fg [--press-rise:1.02] [--press-sink:0.96]"
			onclick={sheetLink}
		>
			<Icon name="plus" size={20} />
			{t.booking}
		</a>
	</div>

	<nav class="px-3 pb-5" aria-label={t.main}>
		<ul class="space-y-0.5">
			{#each mainNavigation as item, index (item.href)}
				{@const active = isActive(item.href, page.url.pathname)}
				<!-- a small gap before the pages one rarely needs -->
				<li class={index === FIRST_RARE ? 'pt-4' : undefined}>
					<a
						href={item.href}
						aria-current={active ? 'page' : undefined}
						class={[
							'press relative flex min-h-tap items-center gap-2.5 rounded-full px-3 text-body tracking-[-0.01em] [--press-rise:1.02] [--press-sink:0.97]',
							active && 'bg-glass-selected font-semibold'
						]}
						onclick={() => setNextTransition('fade')}
					>
						<Icon name={item.icon} size={22} class={active ? 'text-accent' : 'text-muted'} />
						<span class="whitespace-nowrap">{item.label}</span>
					</a>
				</li>
			{/each}
		</ul>
	</nav>
</aside>
