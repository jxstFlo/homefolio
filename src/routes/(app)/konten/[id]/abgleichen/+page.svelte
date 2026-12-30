<script lang="ts">
	import { t } from '#lib/i18n/accounts/index.ts';
	import { enhance } from '$app/forms';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { formatCents } from '#lib/money/index.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const formId = $props.id();
	const submit = formSubmit();
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
</script>

<Screen
	title={t.adjust}
	back={{ href: `/konten/${data.account.id}`, label: data.account.name }}
	large={false}
>
	<p class="mb-4 px-1 text-callout text-muted">
		{t.adjustHint}
	</p>
	<form id={formId} method="POST" action="?/reconcile" use:enhance={submit}>
		<List>
			<TextField
				id={`${formId}-balance`}
				label={t.realBalance}
				name="actualBalance"
				amount
				suffix="€"
				placeholder={formatCents(data.cashCents, { symbol: false })}
				required
				error={errors.actualBalance}
			/>
			<TextField
				id={`${formId}-date`}
				label={t.balanceOn}
				name="date"
				type="date"
				value={data.today}
				required
				error={errors.date}
			/>
		</List>
	</form>
	{#snippet action()}
		<Button type="submit" form={formId}>{t.adjustNow}</Button>
	{/snippet}
</Screen>
