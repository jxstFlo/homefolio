<script lang="ts" module>
	export interface PickerOption {
		value: string;
		label: string;
		/** Second line, e.g. the parent category. */
		detail?: string;
		icon?: string | null;
		color?: string | null;
		/** Group heading for long lists. */
		group?: string;
	}
</script>

<script lang="ts">
	import { t } from '#lib/i18n/ui/index.ts';
	import AmountText from './AmountText.svelte';
	import Icon from './Icon.svelte';
	import IconBadge from './IconBadge.svelte';
	import Sheet from './Sheet.svelte';

	interface Props {
		label: string;
		options: PickerOption[];
		value?: string;
		/** Name of the hidden input sent with the form. */
		name?: string;
		/** Shown when nothing is chosen. */
		placeholder?: string;
		/** Offer "none" as the first choice. */
		noneLabel?: string;
		error?: string | null;
		hint?: string | null;
		onchange?: (value: string) => void;
		/** Search field in the sheet (default: from 12 options). */
		searchable?: boolean;
		testid?: string;
	}

	let {
		label,
		options,
		value = $bindable(''),
		name,
		placeholder = t.choose,
		noneLabel,
		error,
		hint,
		onchange,
		searchable,
		testid
	}: Props = $props();

	let open = $state(false);
	let query = $state('');
	const selected = $derived(options.find((option) => option.value === value));
	const withSearch = $derived(searchable ?? options.length >= 12);
	const filtered = $derived.by(() => {
		const q = query.trim().toLowerCase();
		if (!q) return options;
		return options.filter((option) =>
			`${option.label} ${option.detail ?? ''}`.toLowerCase().includes(q)
		);
	});
	const id = $props.id();

	function choose(next: string) {
		value = next;
		onchange?.(next);
		open = false;
		query = '';
	}
</script>

<li class="list-none" data-testid={testid}>
	<button
		type="button"
		class="flex w-full items-stretch row-press pl-4 text-left"
		aria-haspopup="dialog"
		data-picker={label}
		aria-describedby={error || hint ? `${id}-note` : undefined}
		onclick={() => (open = true)}
	>
		<span class="row-sep flex min-h-row min-w-0 flex-1 items-center gap-3 py-2 pr-4">
			<span class="w-[5.75rem] shrink-0 text-body break-words hyphens-auto text-muted">{label}</span
			>
			<!-- like the booking form: the value, no dropdown arrow; the choice opens as a sheet -->
			<span class="flex min-w-0 flex-1 items-center gap-2.5">
				{#if selected?.icon}<IconBadge icon={selected.icon} color={selected.color} />{/if}
				<span
					class={[
						'line-clamp-2 min-w-0 flex-1 text-body break-words',
						!selected && !noneLabel && 'text-muted opacity-80'
					]}
				>
					{selected?.label ?? (value === '' && noneLabel ? noneLabel : placeholder)}
				</span>
			</span>
		</span>
	</button>
	{#if name}<input type="hidden" {name} {value} />{/if}
	{#if error}
		<p id={`${id}-note`} class="px-4 pb-2 text-footnote text-negative" role="alert">{error}</p>
	{:else if hint}
		<p id={`${id}-note`} class="px-4 pb-2 text-footnote text-muted">{hint}</p>
	{/if}
</li>

{#if open}
	<Sheet
		title={label}
		nested
		size={options.length > 8 ? 'large' : 'auto'}
		onclose={() => (open = false)}
	>
		{#if withSearch}
			<label class="mb-3 flex min-h-tap items-center gap-2 rounded-full glass-flat px-4">
				<Icon name="search" size={18} class="text-muted" />
				<span class="sr-only">{t.search}</span>
				<input
					type="search"
					class="field-control text-body"
					placeholder={t.search}
					autocomplete="off"
					bind:value={query}
				/>
			</label>
		{/if}
		<ul
			class="overflow-hidden rounded-md bg-surface [&>li+li_.row-sep]:hairline-t"
			role="listbox"
			aria-label={label}
		>
			{#if noneLabel && !query}
				<li role="option" aria-selected={value === ''}>
					<button
						type="button"
						class="flex w-full items-stretch row-press pl-4 text-left"
						onclick={() => choose('')}
					>
						<span class="row-sep flex min-h-row flex-1 items-center gap-3 pr-4">
							<span class="flex-1 text-body text-muted">{noneLabel}</span>
							{#if value === ''}<Icon name="check" size={22} class="text-accent" />{/if}
						</span>
					</button>
				</li>
			{/if}
			{#each filtered as option (option.value)}
				<li role="option" aria-selected={value === option.value}>
					<button
						type="button"
						class="flex w-full items-stretch row-press pl-4 text-left"
						onclick={() => choose(option.value)}
					>
						{#if option.icon !== undefined || option.color}
							<span class="flex items-center py-2 pr-3">
								<IconBadge icon={option.icon} color={option.color} />
							</span>
						{/if}
						<span class="row-sep flex min-h-row min-w-0 flex-1 items-center gap-3 py-2 pr-4">
							<span class="min-w-0 flex-1">
								<span class="block truncate text-body">{option.label}</span>
								{#if option.detail}
									<span class="block truncate text-subhead text-muted"
										><AmountText text={option.detail} /></span
									>
								{/if}
							</span>
							{#if value === option.value}<Icon name="check" size={22} class="text-accent" />{/if}
						</span>
					</button>
				</li>
			{/each}
		</ul>
		{#if filtered.length === 0}
			<p class="py-8 text-center text-body text-muted">{t.nothingFound}</p>
		{/if}
	</Sheet>
{/if}
