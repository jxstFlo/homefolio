<script lang="ts">
	import { t } from '#lib/i18n/ui/index.ts';
	import { decimalSign } from '#lib/money/index.ts';
	import Icon from './Icon.svelte';

	interface Props {
		/** Called with a key: digits, the decimal sign, "+", "-", "×", "÷", "=", "back", "clear", "ok". */
		onkey: (key: string) => void;
		testid?: string;
	}

	let { onkey, testid = 'amount-pad' }: Props = $props();

	const KEYS: { key: string; label: string; text?: string; wide?: boolean }[] = [
		{ key: '+', label: t.keys.plus, text: '+' },
		{ key: '-', label: t.keys.minus, text: '−' },
		{ key: '×', label: t.keys.times, text: '×' },
		{ key: '÷', label: t.keys.dividedBy, text: '÷' },
		{ key: '7', label: '7' },
		{ key: '8', label: '8' },
		{ key: '9', label: '9' },
		{ key: '=', label: t.keys.equals, text: '=' },
		{ key: '4', label: '4' },
		{ key: '5', label: '5' },
		{ key: '6', label: '6' },
		{ key: decimalSign(), label: t.keys.decimal, text: decimalSign() },
		{ key: '1', label: '1' },
		{ key: '2', label: '2' },
		{ key: '3', label: '3' },
		{ key: 'back', label: t.keys.back },
		{ key: '0', label: '0', wide: true },
		{ key: 'clear', label: t.keys.clear, text: 'C' },
		{ key: 'ok', label: t.keys.ok, text: t.keys.ok }
	];
</script>

<!-- Calculator keys: the amount field keeps the focus (no system keyboard on the iPhone).
     Keys like the iOS keyboard: 62 px high (lower on a very low screen, so the amount stays visible), digits 28 px, rounded on a grey ground. -->
<div class="grid grid-cols-4 gap-1.5 px-1.5 pt-1.5" data-testid={testid}>
	{#each KEYS as entry (entry.key)}
		<button
			type="button"
			aria-label={entry.label}
			class={[
				'amount press relative flex min-h-[clamp(44px,9.6dvh,62px)] items-center justify-center rounded-[10px] shadow-[0_1px_0_rgb(0_0_0/0.18)] press-wide',
				entry.wide && 'col-span-2',
				entry.key === 'ok'
					? 'bg-accent-fill text-[24px] font-semibold text-accent-fg'
					: ['+', '-', '×', '÷', '='].includes(entry.key)
						? 'bg-surface-2 text-[28px] font-medium text-fg'
						: 'bg-surface text-[28px] font-medium text-fg'
			]}
			onpointerdown={(event) => event.preventDefault()}
			onclick={() => onkey(entry.key)}
		>
			{#if entry.key === 'back'}<Icon name="backspace" size={30} />{:else}{entry.text ??
					entry.label}{/if}
		</button>
	{/each}
</div>
