<script lang="ts">
	import IconBadge from './IconBadge.svelte';

	interface Choice {
		value: string;
		label: string;
		icon?: string | null;
		color?: string | null;
	}

	interface Props {
		choices: Choice[];
		value: string;
		onchoose: (value: string) => void;
		label: string;
		testid?: string;
	}

	let { choices, value, onchoose, label, testid }: Props = $props();
</script>

<div
	class="grid max-h-[45dvh] grid-cols-3 gap-px overflow-y-auto overscroll-contain bg-separator"
	role="group"
	aria-label={label}
	data-testid={testid}
>
	{#each choices as choice (choice.value)}
		<button
			type="button"
			aria-pressed={value === choice.value}
			aria-label={choice.label}
			class={[
				'press relative flex min-h-[64px] flex-col items-center justify-center gap-1 px-1.5 py-2 text-center press-wide',
				value === choice.value
					? 'bg-surface-2 text-(--type,var(--accent)) shadow-[inset_0_-3px_0_var(--type,var(--accent))]'
					: 'bg-surface text-fg'
			]}
			onclick={() => onchoose(choice.value)}
		>
			{#if choice.icon !== undefined}
				<IconBadge icon={choice.icon} color={choice.color} />
			{/if}
			<span class="line-clamp-2 text-subhead leading-tight break-words">{choice.label}</span>
		</button>
	{/each}
</div>
