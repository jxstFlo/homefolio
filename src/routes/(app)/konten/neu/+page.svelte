<script lang="ts">
	import { t } from '#lib/i18n/accounts/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import AccountForm from '#lib/components/AccountForm.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const formId = $props.id();
</script>

<Screen title={t.new} back={{ href: '/konten', label: navigationTexts.accounts }} large={false}>
	<AccountForm id={formId} {...data} {form} />
	{#snippet action()}
		<Button type="submit" form={formId}>{commonTexts.createAccount}</Button>
	{/snippet}
</Screen>
