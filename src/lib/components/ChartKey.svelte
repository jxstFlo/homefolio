<script lang="ts">
	import Amount from './ui/Amount.svelte';
	import type { Cents } from '#lib/money/index.ts';

	interface Item {
		label: string;
		mark: 'line' | 'dashed' | 'plus' | 'minus';
		/** Current value of the line, if it does not stand anywhere else. */
		cents?: Cents;
	}

	let { items }: { items: Item[] } = $props();
	const MARKS = {
		line: 'w-4 border-t-[2.75px] border-accent',
		dashed: 'w-4 border-t-2 border-dashed border-muted',
		plus: 'size-2 rounded-full bg-positive',
		minus: 'size-2 rounded-full bg-negative'
	};
</script>

<!-- What the lines and dots of a chart mean, below the range switch. -->
<ul class="mt-3 flex flex-wrap gap-x-5 gap-y-1 px-1 text-subhead text-muted">
	{#each items as item (item.label)}
		<li class="flex items-center gap-2">
			<span class={MARKS[item.mark]} aria-hidden="true"></span>
			<span
				>{item.label}{#if item.cents !== undefined}&nbsp;<Amount cents={item.cents} />{/if}</span
			>
		</li>
	{/each}
</ul>
