<script lang="ts">
	import { formatCents, type Cents } from '#lib/money/index.ts';

	interface Props {
		cents: Cents;
		/** `signed`: plus green, minus red. `income`: only plus is coloured. `plain`: no colour. */
		tone?: 'signed' | 'income' | 'plain' | 'muted';
		class?: string;
		testid?: string;
	}

	let { cents, tone = 'plain', class: className = '', testid }: Props = $props();
	const color = $derived(
		tone === 'muted'
			? 'text-muted'
			: tone === 'plain'
				? ''
				: cents > 0
					? 'text-positive'
					: cents < 0 && tone === 'signed'
						? 'text-negative'
						: ''
	);
</script>

<span class={['amount', color, className]} data-testid={testid}
	>{formatCents(cents, { signed: tone === 'signed' || tone === 'income' })}</span
>
