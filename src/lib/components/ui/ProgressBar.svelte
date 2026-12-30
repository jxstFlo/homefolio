<script lang="ts">
	interface Props {
		/** Share in basis points (10 000 = 100 %); values above are capped visually. */
		valueBp: number | null;
		/** ok = blue like the rings, done = green (goal reached) */
		level?: 'ok' | 'warn' | 'over' | 'done';
		label: string;
	}

	let { valueBp, level = 'ok', label }: Props = $props();
	const percent = $derived(Math.max(0, Math.min(100, (valueBp ?? 0) / 100)));
</script>

<div
	class="h-2 w-full overflow-hidden rounded-full bg-surface-2"
	role="progressbar"
	aria-label={label}
	aria-valuemin={0}
	aria-valuemax={100}
	aria-valuenow={Math.floor(percent)}
	data-level={level}
>
	<div
		class={[
			'h-full rounded-full',
			level === 'warn' && 'bg-warning',
			level === 'over' && 'bg-negative',
			level === 'done' && 'bg-positive',
			level === 'ok' && 'bg-accent'
		]}
		style:width={`${percent}%`}
	></div>
</div>
