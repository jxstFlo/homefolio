<script lang="ts">
	import { t } from '#lib/i18n/securities/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import SecurityForm from '#lib/components/SecurityForm.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const formId = $props.id();
</script>

<Screen
	title={t.new}
	back={{ href: '/depot/wertpapiere', label: commonTexts.securities }}
	large={false}
>
	<SecurityForm id={formId} security={null} kinds={data.kinds} {form} />
	{#snippet action()}
		<Button type="submit" form={formId}>{commonTexts.createSecurity}</Button>
	{/snippet}
</Screen>
