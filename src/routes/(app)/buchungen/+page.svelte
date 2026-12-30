<script lang="ts">
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t } from '#lib/i18n/bookings/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as feedbackTexts } from '#lib/i18n/feedback/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { goto, refreshAll } from '$app/navigation';
	import Button from '#lib/components/ui/Button.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import IconButton from '#lib/components/ui/IconButton.svelte';
	import List from '#lib/components/ui/List.svelte';
	import type { SwipeAction } from '#lib/components/ui/ListRow.svelte';
	import Picker from '#lib/components/ui/Picker.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Sheet from '#lib/components/ui/Sheet.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import DayList from '#lib/components/DayList.svelte';
	import TransactionRow from '#lib/components/TransactionRow.svelte';
	import UpcomingDays from '#lib/components/UpcomingDays.svelte';
	import WalletPayments from '#lib/components/WalletPayments.svelte';
	import { formatDate, formatDayHeading } from '#lib/dates.ts';
	import { withCurrency } from '#lib/money/index.ts';
	import { ENTRY_TYPE_LABELS } from '#lib/domain/transactions.ts';
	import { postAction } from '#lib/ui/actions.ts';
	import { showFlash } from '#lib/ui/flash-toast.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let filterOpen = $state(false);
	let removed = $state<string[]>([]);

	const groups = $derived(
		data.groups
			.map((group) => ({ ...group, rows: group.rows.filter((row) => !removed.includes(row.id)) }))
			.filter((group) => group.rows.length > 0)
	);
	const upcoming = $derived(
		data.upcoming
			.map((group) => ({
				...group,
				booked: group.booked.filter((row) => !removed.includes(row.id))
			}))
			.filter((group) => group.booked.length + group.planned.length > 0)
	);

	const swipeActions = (row: { id: string }): SwipeAction[] => [
		{
			label: t.duplicate,
			icon: 'copy',
			tone: 'neutral',
			run: () => openSheet(`/buchungen/neu?kopie=${row.id}`)
		},
		{ label: commonTexts.delete, icon: 'trash', tone: 'destructive', run: () => remove(row.id) }
	];

	const accountOptions = $derived(data.accounts.map((a) => ({ value: a.id, label: a.name })));
	const categoryOptions = $derived(data.categories.map((c) => ({ value: c.id, label: c.path })));
	const typeOptions = Object.entries(ENTRY_TYPE_LABELS).map(([value, label]) => ({ value, label }));
	const tagOptions = $derived(data.tags.map((tag) => ({ value: tag, label: tag })));

	/** Active filters (without the search text) as removable chips. */
	const chips = $derived.by(() => {
		const f = data.filters;
		const list: { key: string[]; label: string }[] = [];
		const name = (options: { value: string; label: string }[], value: string) =>
			options.find((option) => option.value === value)?.label ?? value;
		if (f.konto) list.push({ key: ['konto'], label: name(accountOptions, f.konto) });
		if (f.kategorie) list.push({ key: ['kategorie'], label: name(categoryOptions, f.kategorie) });
		if (f.art) list.push({ key: ['art'], label: name(typeOptions, f.art) });
		if (f.tag) list.push({ key: ['tag'], label: `#${f.tag}` });
		if (f.von || f.bis)
			list.push({
				key: ['von', 'bis'],
				label: `${f.von ? formatDate(f.von) : '…'} – ${f.bis ? formatDate(f.bis) : '…'}`
			});
		if (f.min || f.max)
			list.push({
				key: ['min', 'max'],
				label: withCurrency(`${f.min || '0'} – ${f.max || '…'}`, '€')
			});
		return list;
	});

	function withoutFilter(keys: string[]) {
		// a plain value, not reactive state
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const params = new URLSearchParams();
		for (const [key, value] of Object.entries(data.filters)) {
			if (value && !keys.includes(key)) params.set(key, value);
		}
		const query = params.toString();
		return query ? `/buchungen?${query}` : '/buchungen';
	}

	async function remove(id: string) {
		removed = [...removed, id];
		const ok = await postAction(`/buchungen/${id}?/delete`);
		await refreshAll();
		removed = removed.filter((entry) => entry !== id);
		if (ok) showFlash({ text: feedbackTexts.bookingDeleted, restoreId: id });
		else toast(t.notDeletableHere, { kind: 'error' });
	}
</script>

<Screen title={navigationTexts.bookings} refresh>
	{#snippet trailing()}
		<IconButton
			icon="filter"
			label={chips.length > 0 ? t.filterActive(chips.length) : t.filter}
			data-testid="filter-button"
			class={chips.length > 0 ? 'text-accent' : ''}
			onclick={() => (filterOpen = true)}
		/>
	{/snippet}

	<div class="privacy-exempt">
		<form method="GET" role="search" class="mb-3">
			<label class="flex min-h-tap items-center gap-2 rounded-full glass-flat px-4">
				<Icon name="search" size={20} class="shrink-0 text-muted" />
				<span class="sr-only">{t.search}</span>
				<input
					name="q"
					type="search"
					enterkeyhint="search"
					class="field-control text-body"
					placeholder={t.searchIn}
					value={data.filters.q}
				/>
			</label>
			{#each Object.entries(data.filters) as [key, value] (key)}
				{#if key !== 'q' && value}<input type="hidden" name={key} {value} />{/if}
			{/each}
		</form>

		{#if chips.length > 0}
			<div class="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4" data-testid="filter-chips">
				{#each chips as chip (chip.label)}
					<a
						href={withoutFilter(chip.key)}
						class="press relative flex min-h-tap shrink-0 items-center gap-1.5 rounded-full bg-accent-soft pr-3 pl-4 text-subhead font-semibold text-accent"
						aria-label={t.removeFilter(chip.label)}
					>
						{chip.label}
						<Icon name="x" size={16} />
					</a>
				{/each}
			</div>
		{/if}

		<WalletPayments payments={data.payments} />

		{#if groups.length === 0 && upcoming.length === 0}
			{#if data.filtered}
				<EmptyState icon="search" title={t.nothingFound} text={t.nothingFoundHint}>
					<Button href="/buchungen" variant="secondary">{t.resetFilter}</Button>
				</EmptyState>
			{:else}
				<EmptyState icon="list" title={t.empty} text={t.emptyHint}>
					<Button onclick={() => openSheet('/buchungen/neu')} icon="plus">{t.add}</Button>
				</EmptyState>
			{/if}
		{:else}
			<div class="space-y-6" data-testid="transaction-list">
				<UpcomingDays groups={upcoming} word={data.word} actions={swipeActions} />
				{#each groups as group (group.date)}
					<DayList
						heading={formatDayHeading(group.date)}
						sumCents={group.sumCents}
						availableCents={group.availableCents}
						word={data.word}
					>
						{#each group.rows as row (row.id)}
							<TransactionRow {row} actions={swipeActions(row)} />
						{/each}
					</DayList>
				{/each}
			</div>
			{#if data.hasMore}
				<div class="mt-6">
					<Button href={data.moreHref} variant="secondary" data-sveltekit-reset={false}>
						{t.loadOlder}
					</Button>
				</div>
			{/if}
		{/if}
	</div>
</Screen>

{#if filterOpen}
	<Sheet title={t.filter} size="large" onclose={() => (filterOpen = false)} testid="filter-sheet">
		<form
			id="filter-form"
			method="GET"
			action="/buchungen"
			class="space-y-6"
			onsubmit={(event) => {
				event.preventDefault();
				// a plain value, not reactive state
				// eslint-disable-next-line svelte/prefer-svelte-reactivity
				const params = new URLSearchParams();
				for (const [key, value] of new FormData(event.currentTarget)) {
					if (typeof value === 'string' && value.trim()) params.set(key, value.trim());
				}
				filterOpen = false;
				const query = params.toString();
				void goto(query ? `/buchungen?${query}` : '/buchungen');
			}}
		>
			<input type="hidden" name="q" value={data.filters.q} />
			<List>
				<Picker
					label={commonTexts.account}
					name="konto"
					options={accountOptions}
					value={data.filters.konto}
					noneLabel={t.allAccounts}
				/>
				<Picker
					label={commonTexts.category}
					name="kategorie"
					options={categoryOptions}
					value={data.filters.kategorie}
					noneLabel={t.allCategories}
				/>
				<Picker
					label={commonTexts.kind}
					name="art"
					options={typeOptions}
					value={data.filters.art}
					noneLabel={commonTexts.all}
				/>
				{#if tagOptions.length > 0}
					<Picker
						label={t.tag}
						name="tag"
						options={tagOptions}
						value={data.filters.tag}
						noneLabel={commonTexts.all}
					/>
				{/if}
			</List>
			<List header={commonTexts.period}>
				<TextField label={commonTexts.from} name="von" type="date" value={data.filters.von} />
				<TextField label={commonTexts.until} name="bis" type="date" value={data.filters.bis} />
			</List>
			<List header={commonTexts.amount}>
				<TextField
					label={t.amountFrom}
					name="min"
					amount
					suffix="€"
					placeholder={formsTexts.zero}
					value={data.filters.min}
				/>
				<TextField
					label={t.amountTo}
					name="max"
					amount
					suffix="€"
					placeholder={formsTexts.zero}
					value={data.filters.max}
				/>
			</List>
		</form>
		{#snippet footer()}
			<div class="space-y-2">
				<Button type="submit" form="filter-form">{commonTexts.apply}</Button>
				<Button
					variant="plain"
					onclick={() => {
						filterOpen = false;
						void goto(
							data.filters.q ? `/buchungen?q=${encodeURIComponent(data.filters.q)}` : '/buchungen'
						);
					}}
				>
					{commonTexts.reset}
				</Button>
			</div>
		{/snippet}
	</Sheet>
{/if}
