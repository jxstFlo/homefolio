<script lang="ts">
	import { t } from '#lib/i18n/bookings/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as feedbackTexts } from '#lib/i18n/feedback/index.ts';
	import { refreshAll } from '$app/navigation';
	import { formatDate } from '#lib/dates.ts';
	import { negateCents } from '#lib/money/index.ts';
	import type { OpenWalletPayment } from '#lib/server/services/wallet-payments.ts';
	import { postAction } from '#lib/ui/actions.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import ActionSheet from './ui/ActionSheet.svelte';
	import Amount from './ui/Amount.svelte';
	import Icon from './ui/Icon.svelte';
	import List from './ui/List.svelte';
	import ListRow from './ui/ListRow.svelte';

	/** Payments with the phone that the app did not book by itself. */
	let { payments }: { payments: OpenWalletPayment[] } = $props();

	let chosen = $state<OpenWalletPayment | null>(null);
	let settled = $state<string[]>([]);
	const open = $derived(payments.filter((payment) => !settled.includes(payment.id)));

	const nameOf = (payment: OpenWalletPayment) => payment.merchant || t.phonePayment;

	const REASONS: Record<OpenWalletPayment['issue'], (payment: OpenWalletPayment) => string> = {
		amount: (p) => (p.amountText ? t.amountUnclear(p.amountText) : t.amountMissing),
		currency: (p) => t.otherCurrency(p.amountText),
		date: () => t.dateUnclear,
		card: (p) => t.accountOfCard(p.card || t.yourCard),
		double: () => t.maybeDouble
	};
	const HINTS: Record<OpenWalletPayment['issue'], string> = {
		amount: t.hintAmount,
		currency: t.hintCurrency,
		date: t.hintDate,
		card: t.hintCard,
		double: t.hintDouble
	};
	const subtitle = (payment: OpenWalletPayment) =>
		[payment.date && formatDate(payment.date), REASONS[payment.issue](payment)]
			.filter(Boolean)
			.join(' · ');

	const book = (payment: OpenWalletPayment) =>
		void openSheet(`/buchungen/neu?zahlung=${payment.id}`);

	async function dismiss(payment: OpenWalletPayment) {
		settled = [...settled, payment.id];
		const ok = await postAction('/buchungen?/dismissPayment', { id: payment.id });
		await refreshAll();
		settled = settled.filter((id) => id !== payment.id);
		if (!ok) return toast(commonTexts.notWorked, { kind: 'error' });
		toast(t.paymentDiscarded, {
			kind: 'info',
			action: {
				label: feedbackTexts.undo,
				run: async () => {
					const restored = await postAction('/buchungen?/restorePayment', { id: payment.id });
					await refreshAll();
					if (!restored) toast(commonTexts.notWorked, { kind: 'error' });
				}
			}
		});
	}
</script>

{#if open.length > 0}
	<List header={t.checkPayments} footer={t.checkPaymentsHint} class="mb-6" testid="wallet-payments">
		{#each open as payment (payment.id)}
			<ListRow
				title={nameOf(payment)}
				subtitle={subtitle(payment)}
				onclick={() => (chosen = payment)}
				actions={[
					{ label: commonTexts.discard, icon: 'x', tone: 'neutral', run: () => dismiss(payment) },
					{ label: commonTexts.book, icon: 'check', tone: 'accent', run: () => book(payment) }
				]}
			>
				{#snippet leading()}<Icon name="wallet" size={24} class="text-warning" />{/snippet}
				{#snippet trailing()}
					{#if payment.amountCents !== null}
						<Amount cents={negateCents(payment.amountCents)} class="font-semibold" />
					{/if}
				{/snippet}
			</ListRow>
		{/each}
	</List>
{/if}

{#if chosen}
	{@const payment = chosen}
	<ActionSheet
		title={nameOf(payment)}
		message={HINTS[payment.issue]}
		actions={[
			{ label: commonTexts.book, icon: 'check', run: () => book(payment) },
			{ label: commonTexts.discard, icon: 'x', destructive: true, run: () => void dismiss(payment) }
		]}
		onclose={() => (chosen = null)}
	/>
{/if}
