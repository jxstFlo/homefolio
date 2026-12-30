<script lang="ts">
	import { amountParts } from '#lib/ui/amount-text.ts';

	/** A sentence that may contain amounts; they are hidden in privacy mode. `typed`: a name from the user. */
	let { text, typed = false }: { text: string; typed?: boolean } = $props();
</script>

{#each amountParts(text, typed) as part, index (index)}{#if part.amount}<span class="amount"
			>{part.text}</span
		>{:else}{part.text}{/if}{/each}
