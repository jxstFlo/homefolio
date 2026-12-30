<script lang="ts">
	import AmountText from './AmountText.svelte';
	import type { Snippet } from 'svelte';

	interface Props {
		/** Section heading above the group (iOS style). */
		header?: string;
		/** `section` = bold section title like in Apple's apps; `group` = grey label. */
		heading?: 'group' | 'section';
		/** Extra content on the right of the heading, e.g. a day total. */
		aside?: Snippet;
		/** Quiet line below the heading, e.g. the balance at the end of a day. */
		note?: Snippet;
		/** Explanation below the group. */
		footer?: string;
		/** Accessible label when there is no header. */
		label?: string;
		testid?: string;
		/** Target for links like `/einstellungen#datensicherung`. */
		anchor?: string;
		class?: string;
		children: Snippet;
	}

	let {
		header,
		heading = 'group',
		aside,
		note,
		footer,
		label,
		testid,
		anchor,
		class: className = '',
		children
	}: Props = $props();
	const id = $props.id();
</script>

<section
	id={anchor}
	class={['min-w-0', anchor && 'scroll-mt-24', className]}
	aria-labelledby={header ? `${id}-h` : undefined}
	aria-label={header ? undefined : label}
>
	{#if header || aside}
		<div
			class={[
				'flex items-baseline justify-between gap-3',
				heading === 'section' ? 'px-1 pb-2.5' : 'px-4 pb-1.5'
			]}
		>
			{#if header}
				<h2
					id={`${id}-h`}
					class={heading === 'section' ? 'text-title2' : 'text-subhead font-semibold text-muted'}
				>
					{header}
				</h2>
			{/if}
			{@render aside?.()}
		</div>
		{#if note}
			<p class="-mt-1.5 px-4 pb-1.5 text-footnote text-muted">{@render note()}</p>
		{/if}
	{/if}
	<ul
		class="overflow-hidden rounded-xl bg-surface [&>li+li_.row-sep]:hairline-t"
		data-testid={testid}
	>
		{@render children()}
	</ul>
	{#if footer}
		<p class="px-4 pt-1.5 text-footnote text-muted"><AmountText text={footer} /></p>
	{/if}
</section>
