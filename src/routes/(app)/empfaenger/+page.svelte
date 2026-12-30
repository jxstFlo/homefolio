<script lang="ts">
	import { t } from '#lib/i18n/payees/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as bookingsTexts } from '#lib/i18n/bookings/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import ActionSheet from '#lib/components/ui/ActionSheet.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { toastError, updateInPlace } from '#lib/ui/forms.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	/** Selected payee names, in the order they were tapped. */
	let selected = $state<string[]>([]);
	let choosing = $state(false);
	let into = $state('');
	let form: HTMLFormElement;

	const counts = $derived(new Map(data.payees.map((payee) => [payee.name, payee.count])));
	const total = $derived(selected.reduce((sum, name) => sum + (counts.get(name) ?? 0), 0));

	// names that no longer exist (after a merge) drop out of the selection
	$effect(() => {
		const known = new Set(data.payees.map((payee) => payee.name));
		if (selected.some((name) => !known.has(name))) {
			selected = selected.filter((name) => known.has(name));
		}
	});

	function toggle(name: string) {
		selected = selected.includes(name)
			? selected.filter((entry) => entry !== name)
			: [...selected, name];
	}

	/** The name with the most bookings first – that is usually the one to keep. */
	const choices = $derived(
		[...selected].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))
	);

	const submit: SubmitFunction = () => {
		return async (answer) => {
			const { result } = answer;
			if (result.type === 'error') return toastError(result);
			await updateInPlace(answer, { reset: false });
			if (result.type === 'success') {
				const changed = Number(result.data?.merged ?? 0);
				toast(t.merged(bookingsTexts.bookings(changed)));
				selected = [];
			} else if (result.type === 'failure') {
				const errors = (result.data?.errors ?? {}) as Record<string, string>;
				toast(errors._form ?? commonTexts.notWorked, { kind: 'error' });
			}
		};
	};
</script>

<Screen title={navigationTexts.payees} back={{ href: '/mehr', label: navigationTexts.more }}>
	{#if data.payees.length === 0}
		<EmptyState icon="person" title={t.empty} text={t.emptyHint} />
	{:else}
		<List header={t.all} footer={t.hint}>
			{#each data.payees as payee (payee.name)}
				{@const isSelected = selected.includes(payee.name)}
				<ListRow
					onclick={() => toggle(payee.name)}
					pressed={isSelected}
					chevron={false}
					title={payee.name}
					subtitle={bookingsTexts.bookings(payee.count)}
					testid="payee-row"
				>
					{#snippet leading()}
						<span
							class={[
								'flex size-6 shrink-0 items-center justify-center rounded-full border-2',
								isSelected ? 'border-accent-fill bg-accent-fill text-accent-fg' : 'border-separator'
							]}
							aria-hidden="true"
						>
							{#if isSelected}<Icon name="check" size={14} />{/if}
						</span>
					{/snippet}
				</ListRow>
			{/each}
		</List>
	{/if}

	<form method="POST" action="?/merge" bind:this={form} use:enhance={submit} hidden>
		{#each selected as name (name)}<input type="hidden" name="payee" value={name} />{/each}
		<input type="hidden" name="into" value={into} />
	</form>

	{#snippet action()}
		<Button
			icon="merge"
			disabled={selected.length < 2}
			onclick={() => (choosing = true)}
			data-testid="merge-payees"
		>
			{selected.length < 2 ? t.choosePair : t.merge(selected.length)}
		</Button>
	{/snippet}
</Screen>

{#if choosing}
	<ActionSheet
		title={t.whichName}
		message={t.getThisName(bookingsTexts.bookings(total))}
		actions={choices.map((name) => ({
			label: name,
			run: () => {
				into = name;
				setTimeout(() => form.requestSubmit());
			}
		}))}
		onclose={() => (choosing = false)}
	/>
{/if}
