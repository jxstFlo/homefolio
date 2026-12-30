<script lang="ts">
	import { t } from '#lib/i18n/ui/index.ts';
	import AmountText from './AmountText.svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { formatDateWeekday } from '#lib/dates.ts';

	type Props = HTMLInputAttributes & {
		label: string;
		error?: string | null;
		hint?: string | null;
		/** Money/number: tabular digits, decimal keyboard. Hidden in privacy mode, except percentages. */
		amount?: boolean;
		/** Suffix shown after the input, e.g. "€" or "%". */
		suffix?: string;
		value?: string | number | null;
	};

	let {
		label,
		error,
		hint,
		amount = false,
		suffix,
		id,
		type,
		placeholder,
		value = $bindable(),
		class: className = '',
		...rest
	}: Props = $props();
	const fallbackId = $props.id();
	const inputId = $derived(id ?? fallbackId);
	const isDate = $derived(type === 'date');
	const dateText = $derived(
		typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDateWeekday(value) : ''
	);

	function openPicker(event: MouseEvent & { currentTarget: HTMLInputElement }) {
		try {
			event.currentTarget.showPicker?.();
		} catch {
			// not supported – the browser opens its own picker
		}
	}
</script>

<!--
	One row of the form pattern: label on the left, value on
	the right – the same as in the booking form. Dates show as text ("Mi. 2.12.2026"); the real
	date input lies invisibly on top, so Safari's own date styling cannot shift the row.
-->
<li class="list-none">
	<div class="pl-4">
		<div class="row-sep relative flex min-h-row items-center gap-3 py-2 pr-4">
			<label
				for={inputId}
				class="relative z-10 w-[5.75rem] shrink-0 text-body break-words hyphens-auto text-muted"
				>{label}</label
			>
			{#if isDate}
				<span class="relative z-10 flex min-h-tap min-w-0 flex-1 items-center">
					<span
						class={['text-body whitespace-nowrap', !dateText && 'text-muted opacity-80']}
						aria-hidden="true">{dateText || placeholder || t.optional}</span
					>
					<input
						id={inputId}
						type="date"
						class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
						aria-invalid={error ? 'true' : undefined}
						aria-describedby={error || hint ? `${inputId}-note` : undefined}
						bind:value
						onclick={openPicker}
						{...rest}
					/>
				</span>
			{:else}
				<span class="relative z-10 flex min-w-0 flex-1 items-baseline gap-1">
					<input
						id={inputId}
						{type}
						{placeholder}
						class={[
							'field-control text-body',
							amount && (suffix === '%' ? 'tabular-nums' : 'amount'),
							className
						]}
						inputmode={amount ? 'decimal' : undefined}
						autocomplete="off"
						aria-invalid={error ? 'true' : undefined}
						aria-describedby={error || hint ? `${inputId}-note` : undefined}
						bind:value
						{...rest}
					/>
					{#if suffix}<span class="text-body text-muted" aria-hidden="true">{suffix}</span>{/if}
				</span>
			{/if}
			<!-- the whole row focuses the field, like a label -->
			<label for={inputId} class="absolute inset-0" aria-hidden="true"></label>
		</div>
	</div>
	{#if error}
		<p id={`${inputId}-note`} class="px-4 pb-2 text-footnote text-negative" role="alert">
			<AmountText text={error} />
		</p>
	{:else if hint}
		<p id={`${inputId}-note`} class="px-4 pb-2 text-footnote text-muted">
			<AmountText text={hint} />
		</p>
	{/if}
</li>
