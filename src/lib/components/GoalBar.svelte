<script lang="ts">
	interface Props {
		/** Current share in basis points. */
		shareBp: number;
		/** Goal in basis points, shown as a mark. */
		goalBp: number;
		/** Too far away from the goal (orange). */
		outside: boolean;
		label: string;
	}

	let { shareBp, goalBp, outside, label }: Props = $props();
</script>

<!-- Share of a security with a mark for its goal. Stays visible in privacy mode, like the charts: it shows no number. -->
<div class="relative py-1" role="img" aria-label={label}>
	<div class="h-2 w-full overflow-hidden rounded-full bg-surface-2">
		<div
			class={['h-full rounded-full', outside ? 'bg-warning' : 'bg-accent']}
			style:width={`${Math.min(100, shareBp / 100)}%`}
		></div>
	</div>
	<span
		class="absolute inset-y-0 w-[3px] -translate-x-1/2 rounded-full bg-fg ring-2 ring-surface"
		style:left={`clamp(2px, ${goalBp / 100}%, calc(100% - 2px))`}
	></span>
</div>
