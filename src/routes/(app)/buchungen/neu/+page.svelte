<script lang="ts">
	import { t } from '#lib/i18n/bookings/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import Button from '#lib/components/ui/Button.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import TransactionForm from '#lib/components/TransactionForm.svelte';
	import { CONTROL_COLOR, CONTROL_FILL } from '#lib/ui/type-color.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const formId = $props.id();
	/* svelte-ignore state_referenced_locally */
	let type = $state(data.values.type);
</script>

<Screen
	title={data.isCopy
		? t.duplicateBooking
		: data.isPayment
			? t.bookPayment
			: navigationTexts.newBooking}
	back={{ href: '/buchungen', label: navigationTexts.bookings }}
	large={false}
>
	{#if data.accounts.length === 0}
		<EmptyState icon="bank" title={t.accountFirst} text={t.accountFirstHint}>
			<Button href="/konten/neu">{commonTexts.createAccount}</Button>
		</EmptyState>
	{:else}
		<div class="privacy-exempt">
			{#key data.formKey}
				<TransactionForm
					id={formId}
					values={data.values}
					accounts={data.accounts}
					categories={data.categories}
					errors={form?.errors}
					quick
					templates={data.isCopy || data.isPayment ? [] : data.templates}
					bind:type
				/>
			{/key}
		</div>
	{/if}

	{#snippet action()}
		{#if data.accounts.length > 0}
			<div class="flex gap-3">
				<Button
					type="submit"
					form={formId}
					icon="check"
					class="flex-[2] text-accent-fg"
					style={`background-color: ${CONTROL_FILL}`}
				>
					{commonTexts.save}
				</Button>
				<Button
					type="submit"
					form={formId}
					name="next"
					value="1"
					variant="secondary"
					class="flex-1 border-[1.5px]"
					style={`border-color: ${CONTROL_COLOR}; color: ${CONTROL_COLOR}`}
				>
					{commonTexts.next}
				</Button>
			</div>
		{/if}
	{/snippet}
</Screen>
