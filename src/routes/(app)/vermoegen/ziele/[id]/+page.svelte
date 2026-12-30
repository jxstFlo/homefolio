<script lang="ts">
	import { enhance } from '$app/forms';
	import ActionSheet from '#lib/components/ui/ActionSheet.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import Toggle from '#lib/components/ui/Toggle.svelte';
	import { t } from '#lib/i18n/assets/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { formatCents } from '#lib/money/index.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const goal = $derived(data.goal);
	const formId = $props.id();
	const submit = formSubmit();
	let deleteForm: HTMLFormElement;
	let confirmDelete = $state(false);
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const raw = (key: string): string | undefined => {
		const entry = form?.values?.[key as keyof typeof form.values];
		return typeof entry === 'string' ? entry : undefined;
	};
</script>

<Screen
	title={goal ? t.goal : t.newGoal}
	back={{ href: '/vermoegen', label: t.back }}
	large={false}
	menu={goal
		? [
				{
					label: t.deleteGoal,
					icon: 'trash',
					destructive: true,
					run: () => (confirmDelete = true)
				}
			]
		: []}
>
	<form id={formId} method="POST" action="?/save" class="space-y-6" use:enhance={submit}>
		<List>
			<TextField
				id={`${formId}-name`}
				label={commonTexts.name}
				name="name"
				placeholder={t.goalNameExample}
				value={raw('name') ?? goal?.name ?? ''}
				required
				error={errors.name}
			/>
			<TextField
				id={`${formId}-target`}
				label={t.goalAmount}
				name="target"
				amount
				suffix="€"
				placeholder={t.goalAmountExample}
				value={raw('target') ?? (goal ? formatCents(goal.targetCents, { symbol: false }) : '')}
				required
				error={errors.target}
			/>
			<TextField
				id={`${formId}-targetDate`}
				label={t.untilWhen}
				name="targetDate"
				type="date"
				value={raw('targetDate') ?? goal?.targetDate ?? ''}
				error={errors.targetDate}
			/>
		</List>
		<List header={t.measuredBy} footer={t.measuredByHint}>
			{#each data.accounts as account (account.id)}
				<Toggle
					label={account.name}
					name="accountIds"
					value={account.id}
					checked={goal?.accountIds.includes(account.id) ?? false}
				/>
			{/each}
		</List>
		{#if errors._form}<p class="px-4 text-footnote text-negative" role="alert">
				{errors._form}
			</p>{/if}
	</form>
	<form bind:this={deleteForm} method="POST" action="?/delete" use:enhance={submit} hidden></form>

	{#snippet action()}
		<Button type="submit" form={formId}>{commonTexts.save}</Button>
	{/snippet}
</Screen>

{#if confirmDelete}
	<ActionSheet
		title={t.deleteGoalAsk}
		nested
		actions={[
			{ label: commonTexts.delete, destructive: true, run: () => deleteForm.requestSubmit() }
		]}
		onclose={() => (confirmDelete = false)}
	/>
{/if}
