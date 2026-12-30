<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	type Common = {
		/** `primary` = the one main action of a screen. */
		variant?: 'primary' | 'secondary' | 'destructive' | 'plain' | 'tinted';
		/** `large` = 52px high and full width (main actions); `regular` = 44px. */
		size?: 'large' | 'regular';
		icon?: IconName;
		full?: boolean;
		class?: string;
		children?: Snippet;
	};
	type Props = Common &
		((HTMLButtonAttributes & { href?: undefined }) | (HTMLAnchorAttributes & { href: string }));

	let {
		variant = 'primary',
		size = 'large',
		icon,
		full,
		class: className = '',
		children,
		...rest
	}: Props = $props();

	const classes = $derived([
		'relative inline-flex items-center justify-center gap-2 font-semibold press select-none disabled:pointer-events-none disabled:opacity-50',
		size === 'large'
			? 'min-h-button rounded-lg px-5 text-headline'
			: 'min-h-tap rounded-md px-4 text-body',
		(full ?? size === 'large') && 'w-full press-wide',
		variant === 'primary' && 'bg-accent-fill text-accent-fg [--press-light:rgb(255_255_255/0.28)]',
		variant === 'secondary' && 'bg-surface text-accent',
		variant === 'tinted' && 'bg-accent-soft text-accent',
		variant === 'destructive' && 'bg-surface text-negative',
		variant === 'plain' && 'bg-transparent text-accent',
		className
	]);
</script>

{#if rest.href !== undefined}
	<a class={classes} {...rest as HTMLAnchorAttributes}>
		{#if icon}<Icon name={icon} size={22} />{/if}
		{@render children?.()}
	</a>
{:else}
	<button type="button" class={classes} {...rest as HTMLButtonAttributes}>
		{#if icon}<Icon name={icon} size={22} />{/if}
		{@render children?.()}
	</button>
{/if}
