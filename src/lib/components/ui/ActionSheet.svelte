<script lang="ts" module>
	export interface Action {
		label: string;
		icon?: import('./icons.ts').IconName;
		destructive?: boolean;
		/** Link target (opens as sheet when `sheet` is set). */
		href?: string;
		sheet?: boolean;
		run?: () => void;
	}
</script>

<script lang="ts">
	import { t } from '#lib/i18n/ui/index.ts';
	import { goto } from '$app/navigation';
	import { ignoreSecondTap } from '#lib/ui/second-tap.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import Icon from './Icon.svelte';
	import Sheet from './Sheet.svelte';

	interface Props {
		actions: Action[];
		onclose: () => void;
		/** Question or hint above the actions ("Konto wirklich löschen?"). */
		title?: string;
		message?: string;
		nested?: boolean;
	}

	let { actions, onclose, title, message, nested = false }: Props = $props();

	function select(action: Action, tap: MouseEvent) {
		ignoreSecondTap(tap);
		onclose();
		// let the sheet go away first, then act
		setTimeout(() => {
			if (action.run) action.run();
			else if (action.href && action.sheet) void openSheet(action.href);
			else if (action.href) void goto(action.href);
		}, 10);
	}
</script>

<!-- Floats above the page like a menu of iOS: large rows with the symbol in front. -->
<Sheet {onclose} {nested} floating testid="action-sheet">
	{#if title || message}
		<div class="px-6 pt-5 pb-3 text-center">
			{#if title}<p class="text-title3">{title}</p>{/if}
			{#if message}<p class="mt-1 text-subhead text-fg/75">{message}</p>{/if}
		</div>
	{/if}
	<div class="flex flex-col gap-1 p-2">
		{#each actions as action, index (action.label)}
			{@const apart = action.destructive && index > 0 && !actions[index - 1].destructive}
			{#if apart && action.icon}
				<div class="mx-4 h-px bg-fg/12" aria-hidden="true"></div>
			{/if}
			<button
				type="button"
				class={[
					'press relative flex min-h-16 w-full items-center py-2 text-title3 press-wide',
					// with symbols: rows of a menu; without: the buttons that answer a question
					action.icon
						? 'gap-4 rounded-[20px] px-4 text-left font-medium active:bg-glass-selected'
						: [
								'justify-center rounded-full px-5 text-center',
								action.destructive ? 'bg-negative/15' : 'bg-glass-selected'
							],
					action.destructive ? 'text-negative' : 'text-fg'
				]}
				onclick={(event) => select(action, event)}
			>
				{#if action.icon}
					<span
						class={[
							'flex size-11 shrink-0 items-center justify-center rounded-full',
							action.destructive ? 'bg-negative/15' : 'bg-glass-selected'
						]}
					>
						<Icon name={action.icon} size={24} />
					</span>
				{/if}
				<span class="min-w-0">{action.label}</span>
			</button>
		{/each}
	</div>
	{#snippet footer()}
		<button
			type="button"
			class="press relative flex min-h-16 w-full items-center justify-center rounded-full glass-menu text-title3 text-fg press-wide"
			onclick={(event) => {
				ignoreSecondTap(event);
				onclose();
			}}
		>
			{t.cancel}
		</button>
	{/snippet}
</Sheet>
