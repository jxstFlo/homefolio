<script lang="ts">
	import { decimalSign, formatCents, type Cents } from '#lib/money/index.ts';

	interface Props {
		cents: Cents;
		testid?: string;
	}

	let { cents, testid }: Props = $props();
	const text = $derived(formatCents(cents));
	// The euros carry the weight, the cents step back.
	const decimals = $derived(text.lastIndexOf(decimalSign()));
</script>

<!-- The one big number a page opens with. Long amounts get smaller
     instead of wrapping: a digit is a little more than half as wide as the font is high. -->
<div class="@container">
	<p
		class="text-hero tracking-[-0.028em] whitespace-nowrap [--size:47px] md:text-hero-lg md:[--size:64px]"
		style:font-size={`min(var(--size), 100cqi / ${text.length * 0.6})`}
		data-testid={testid}
	>
		<span class="amount"
			>{text.slice(0, decimals)}<span class="text-muted">{text.slice(decimals)}</span></span
		>
	</p>
</div>
