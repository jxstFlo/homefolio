<script lang="ts">
	import { t as formsTexts } from '#lib/i18n/forms/index.ts';
	import { t } from '#lib/i18n/interest/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { enhance } from '$app/forms';
	import ActionSheet from '#lib/components/ui/ActionSheet.svelte';
	import Amount from '#lib/components/ui/Amount.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { addDays, formatDate } from '#lib/dates.ts';
	import { rateOn } from '#lib/domain/interest.ts';
	import { formatPercentBp, type Cents } from '#lib/money/index.ts';
	import { formSubmit } from '#lib/ui/forms.ts';
	import type { PageProps } from './$types';

	interface PaidRow {
		id: string;
		date: string;
		bookedCents: Cents;
		newCents: Cents;
	}

	let { data, form }: PageProps = $props();
	const formId = $props.id();
	const submit = formSubmit();
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const raw = (key: string): string | undefined => {
		const entry = (form?.values as Record<string, unknown> | undefined)?.[key];
		return typeof entry === 'string' ? entry : undefined;
	};
	const rate = $derived(data.rate);
	/** Set when the server asks what happens with interest that is already booked. */
	const paid = $derived(
		(form as { paid?: { key: string; bookings: PaidRow[] } } | null | undefined)?.paid
	);

	/* svelte-ignore state_referenced_locally */
	let kind = $state<'normal' | 'promo'>(
		(raw('kind') as 'normal' | 'promo' | undefined) ?? (rate?.validUntil ? 'promo' : 'normal')
	);
	/* svelte-ignore state_referenced_locally */
	let validFrom = $state(raw('validFrom') ?? rate?.validFrom ?? data.today);
	/* svelte-ignore state_referenced_locally */
	let validUntil = $state(raw('validUntil') ?? rate?.validUntil ?? '');
	let paidChoice = $state<'keep' | 'update'>('keep');
	let deleteForm: HTMLFormElement;
	let confirmDelete = $state(false);

	/** What applies after the promotion; null = has to be entered. */
	const nextRateBp = $derived(validUntil ? rateOn(data.others, addDays(validUntil, 1)) : null);
	const kindHint = $derived(
		kind === 'normal'
			? t.validFromHint
			: nextRateBp !== null
				? t.promoHintRate(formatPercentBp(nextRateBp))
				: t.promoHint
	);
</script>

<Screen
	title={rate ? t.change : t.new}
	back={{ href: `/konten/${data.account.id}/zinsen`, label: commonTexts.interest }}
	large={false}
	menu={rate
		? [
				{
					label: t.delete,
					icon: 'trash',
					destructive: true,
					run: () => (confirmDelete = true)
				}
			]
		: undefined}
>
	<form id={formId} method="POST" action="?/save" class="space-y-6" use:enhance={submit}>
		<Segmented
			label={t.kind}
			name="kind"
			options={[
				{ value: 'normal', label: t.normal },
				{ value: 'promo', label: t.promo }
			]}
			bind:value={kind}
		/>
		<List footer={kindHint}>
			<TextField
				id={`${formId}-rate`}
				label={t.perYear}
				name="rate"
				amount
				suffix="%"
				placeholder={formsTexts.egRate}
				value={raw('rate') ?? (rate ? formatPercentBp(rate.rateBp).replace(/\s?%/, '') : '')}
				required
				error={errors.rate}
			/>
			<TextField
				id={`${formId}-validFrom`}
				label={commonTexts.validFrom}
				name="validFrom"
				type="date"
				bind:value={validFrom}
				required
				error={errors.validFrom}
			/>
			{#if kind === 'promo'}
				<TextField
					id={`${formId}-validUntil`}
					label={t.validUntil}
					name="validUntil"
					type="date"
					placeholder={t.lastDay}
					bind:value={validUntil}
					error={errors.validUntil}
				/>
				{#if nextRateBp === null}
					<TextField
						id={`${formId}-nextRate`}
						label={t.rateAfter}
						name="nextRate"
						amount
						suffix="%"
						placeholder={formsTexts.egNextRate}
						value={raw('nextRate') ?? ''}
						error={errors.nextRate}
					/>
				{/if}
			{/if}
		</List>

		{#if paid}
			<div class="space-y-2">
				<p class="px-4 text-callout" role="alert">{errors._form}</p>
				<List
					label={t.alreadyBooked}
					footer={paidChoice === 'keep' ? t.keepHint : t.updateHint}
					testid="paid-interest"
				>
					{#each paid.bookings as booking (booking.id)}
						<ListRow>
							<span class="block text-body">{formatDate(booking.date)}</span>
							<span class="block text-subhead text-muted"
								>{t.booked} <Amount cents={booking.bookedCents} /></span
							>
							{#snippet trailing()}<span class="text-muted">{t.newAmount}&nbsp;</span><Amount
									cents={booking.newCents}
									class="font-semibold"
								/>{/snippet}
						</ListRow>
					{/each}
					<li class="list-none px-4 py-2.5">
						<Segmented
							label={t.whatToDo}
							name="paidChoice"
							options={[
								{ value: 'keep', label: t.keep },
								{ value: 'update', label: t.update }
							]}
							bind:value={paidChoice}
						/>
					</li>
				</List>
			</div>
			<input type="hidden" name="paidKey" value={paid.key} />
		{/if}

		{#if errors._form && !paid}<p class="px-4 text-footnote text-negative" role="alert">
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
		title={t.deleteAsk}
		message={t.deleteHint}
		nested
		actions={[
			{ label: commonTexts.delete, destructive: true, run: () => deleteForm.requestSubmit() }
		]}
		onclose={() => (confirmDelete = false)}
	/>
{/if}
