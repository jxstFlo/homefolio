<script lang="ts">
	import { t } from '#lib/i18n/rebalancing/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import Toggle from '#lib/components/ui/Toggle.svelte';
	import { formatPercentInput, FULL_BP, parsePercentBp } from '#lib/domain/rebalancing.ts';
	import { formatCents, formatPercentBp, withPercent } from '#lib/money/index.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const formId = $props.id();
	const submit = formSubmit();
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const raw = (key: string): string | undefined => {
		const entry = form?.values?.[key as keyof typeof form.values];
		return typeof entry === 'string' ? entry : undefined;
	};

	/** What is typed per security; empty = no goal. */
	let goals = $state(
		untrack(() =>
			Object.fromEntries(
				data.items.map((item) => [
					item.id,
					raw(`ziel-${item.id}`) ?? (item.goalBp === null ? '' : formatPercentInput(item.goalBp))
				])
			)
		)
	);
	const typed = $derived(Object.values(goals).filter((text) => text.trim() !== ''));
	const sumBp = $derived(typed.reduce((sum, text) => sum + (parsePercentBp(text) ?? 0), 0));
	const rest = $derived(FULL_BP - sumBp);
	const hasPositions = $derived(data.items.some((item) => item.currentPercent !== null));

	function takeCurrent() {
		for (const item of data.items)
			goals[item.id] = item.currentPercent === null ? '' : String(item.currentPercent);
	}
</script>

<Screen
	title={t.targets}
	back={{ href: '/depot/rebalancing', label: commonTexts.rebalancing }}
	large={false}
>
	<form id={formId} method="POST" action="?/save" class="space-y-6" use:enhance={submit}>
		<List header={t.wanted} footer={t.wantedHint} testid="goal-fields">
			{#each data.items as item (item.id)}
				{@const id = `${formId}-${item.id}`}
				{@const error = errors[`ziel-${item.id}`]}
				<!-- names of securities are long: here the name gets the room and the number stands right -->
				<li class="pl-4">
					<label for={id} class="row-sep flex min-h-row cursor-text items-center gap-3 py-2 pr-4">
						<span class="min-w-0 flex-1">
							<span class="line-clamp-2 block text-body break-words">{item.name}</span>
							<span class="block text-subhead text-muted"
								>{#if item.currentPercent === null}{t.notHeld}{:else}{t.today}
									<span class="tabular-nums">{withPercent(String(item.currentPercent))}</span
									>{/if}</span
							>
							{#if error}<span
									id={`${id}-note`}
									class="block text-footnote text-negative"
									role="alert">{error}</span
								>{/if}
						</span>
						<input
							{id}
							name={`ziel-${item.id}`}
							class="min-h-tap w-20 shrink-0 rounded-md bg-surface-2 px-3 text-right text-body tabular-nums placeholder:text-muted"
							inputmode="decimal"
							autocomplete="off"
							placeholder="–"
							aria-label={item.name}
							aria-invalid={error ? 'true' : undefined}
							aria-describedby={error ? `${id}-note` : undefined}
							bind:value={goals[item.id]}
						/>
						<span class="-ml-1 text-body text-muted" aria-hidden="true">%</span>
					</label>
				</li>
			{/each}
			<ListRow title={t.together}>
				{#snippet trailing()}
					<span class="text-right" data-testid="goal-sum" aria-live="polite">
						<span class={['block font-semibold tabular-nums', rest < 0 && 'text-negative']}
							>{formatPercentBp(sumBp)}</span
						>
						{#if typed.length > 0 && rest !== 0}
							<span
								class={[
									'block text-subhead tabular-nums',
									rest < 0 ? 'text-negative' : 'text-muted'
								]}
								>{rest > 0
									? commonTexts.left(formatPercentBp(rest))
									: commonTexts.tooMuch(formatPercentBp(-rest))}</span
							>
						{/if}
					</span>
				{/snippet}
			</ListRow>
		</List>
		{#if errors._form}<p class="px-4 text-footnote text-negative" role="alert">
				{errors._form}
			</p>{/if}
		{#if hasPositions}
			<List>
				<ListRow title={t.takeToday} subtitle={t.takeTodayHint} onclick={takeCurrent} />
			</List>
		{/if}
		<List header={t.rules}>
			<TextField
				id={`${formId}-tolerance`}
				label={t.tolerance}
				name="tolerance"
				amount
				suffix="%"
				value={raw('tolerance') ?? formatPercentInput(data.toleranceBp)}
				hint={t.toleranceHint}
				error={errors.tolerance}
				required
			/>
			<TextField
				id={`${formId}-min`}
				label={t.minimum}
				name="minOrder"
				amount
				suffix="€"
				placeholder={t.none}
				value={raw('minOrder') ??
					(data.minOrderCents > 0 ? formatCents(data.minOrderCents, { symbol: false }) : '')}
				hint={t.minimumHint}
				error={errors.minOrder}
			/>
			<Toggle
				label={t.wholeUnits}
				name="wholeUnits"
				hint={t.wholeUnitsHint}
				checked={form ? raw('wholeUnits') === 'on' : data.wholeUnits}
			/>
		</List>
	</form>

	{#snippet action()}
		<Button type="submit" form={formId}>{commonTexts.save}</Button>
	{/snippet}
</Screen>
