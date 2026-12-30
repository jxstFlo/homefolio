<script lang="ts">
	import { t } from '#lib/i18n/accounts/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import Amount from '#lib/components/ui/Amount.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import HeroAmount from '#lib/components/ui/HeroAmount.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import IconBadge from '#lib/components/ui/IconBadge.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Screen from '#lib/components/ui/Screen.svelte';
	import { invalidateAll } from '$app/navigation';
	import { moveItem, NO_BANK_KEY } from '#lib/domain/accounts.ts';
	import { openSheet } from '#lib/ui/sheets.svelte.ts';
	import { sortHandle } from '#lib/ui/sortable.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const empty = $derived(data.groups.every((group) => group.accounts.length === 0));

	// "Bearbeiten": banks and the accounts inside a bank can be moved by their handles (iOS style).
	// Each move is shown at once and saved right away; the order applies everywhere in the app.
	type Group = (typeof data.groups)[number];
	let editing = $state(false);
	let order = $state<Group[]>([]);
	const groupKey = (group: Group) => group.bank?.id ?? NO_BANK_KEY;

	function startEditing() {
		order = data.groups.map((group) => ({ ...group, accounts: [...group.accounts] }));
		editing = true;
	}

	async function finishEditing() {
		editing = false;
		await invalidateAll();
	}

	async function save(body: { banks?: string[]; accounts?: string[] }) {
		try {
			const response = await fetch('/api/accounts/order', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!response.ok) throw new Error(String(response.status));
		} catch {
			toast(t.orderNotSaved, { kind: 'error' });
			startEditing();
		}
	}

	/** Banks and the group "Ohne Bank" move like one list. */
	function moveBank(from: number, to: number) {
		order = moveItem(order, from, to);
		void save({ banks: order.map(groupKey) });
	}

	function moveAccount(key: string, from: number, to: number) {
		order = order.map((group) =>
			groupKey(group) === key ? { ...group, accounts: moveItem(group.accounts, from, to) } : group
		);
		const group = order.find((entry) => groupKey(entry) === key);
		if (group) void save({ accounts: group.accounts.map((account) => account.id) });
	}

	/** The kind of account only where the name does not already say it. */
	const subtitle = (account: Group['accounts'][number]) =>
		[
			account.typeLabel === account.name ? null : account.typeLabel,
			account.archived ? 'archiviert' : null,
			account.includeInNetWorth ? null : t.notInNetWorth
		]
			.filter(Boolean)
			.join(' · ') || undefined;

	const sortItems = (selector: string) => () => [
		...document.querySelectorAll<HTMLElement>(selector)
	];

	const menu = $derived([
		{ label: t.addBank, icon: 'bank' as const, href: '/konten/banken/neu', sheet: true },
		...data.groups
			.filter((group) => group.bank)
			.map((group) => ({
				label: t.editNamed(group.bank!.name),
				icon: 'pencil' as const,
				href: `/konten/banken/${group.bank!.id}`,
				sheet: true
			})),
		...(data.archivedCount > 0
			? [
					{
						label: data.showArchived ? t.hideArchived : t.showArchived(data.archivedCount),
						icon: 'archive' as const,
						href: data.showArchived ? '/konten' : '/konten?archiv'
					}
				]
			: [])
	]);
</script>

<Screen
	title={navigationTexts.accounts}
	privacy={!editing}
	refresh={!editing}
	wide={!editing && data.groups.length > 1}
	menu={editing ? [] : menu}
	textButton={empty
		? undefined
		: editing
			? { label: t.done, prominent: true, onclick: finishEditing, testid: 'edit-order' }
			: { label: t.edit, onclick: startEditing, testid: 'edit-order' }}
	add={editing ? undefined : { label: t.addAccount, onclick: () => openSheet('/konten/neu') }}
>
	{#if empty && data.groups.length === 0}
		<EmptyState icon="bank" title={t.first} text={t.firstHint}>
			<Button onclick={() => openSheet('/konten/neu')}>{commonTexts.createAccount}</Button>
		</EmptyState>
	{:else if editing}
		<div class="space-y-4" data-testid="reorder">
			{#each order as group, groupIndex (groupKey(group))}
				{@const key = groupKey(group)}
				{@const name = group.bank?.name ?? commonTexts.noBank}
				<!-- Same layout as the list outside the edit mode: small heading, then the card. -->
				<section
					aria-label={name}
					data-sort-bank
					data-testid="reorder-group"
					class="rounded-xl bg-bg"
				>
					<div class="flex min-h-tap items-center gap-3 pr-1 pl-4">
						<h2 class="min-w-0 flex-1 text-subhead font-semibold text-muted">{name}</h2>
						<button
							type="button"
							class="-my-1 flex size-tap shrink-0 cursor-grab touch-none items-center justify-center text-muted"
							aria-label={group.bank ? t.moveBank(name) : t.moveNoBank}
							{@attach sortHandle(groupIndex, {
								items: sortItems('[data-sort-bank]'),
								onmove: moveBank
							})}
						>
							<Icon name="grip" size={22} />
						</button>
					</div>
					<ul class="overflow-hidden rounded-xl bg-surface">
						{#each group.accounts as account, accountIndex (account.id)}
							<li
								class="flex min-h-row items-center gap-3 bg-surface pr-1 pl-4 [&+&]:hairline-t"
								data-sort-account={key}
							>
								{#if group.bank}
									<IconBadge
										shape="square"
										text={group.bank.short ?? group.bank.name.slice(0, 2).toUpperCase()}
										color={group.bank.color}
									/>
								{:else}
									<IconBadge shape="square" icon="wallet" />
								{/if}
								<span class="min-w-0 flex-1 py-2">
									<span class="block text-body break-words">{account.name}</span>
									<span class="block truncate text-subhead text-muted">{account.typeLabel}</span>
								</span>
								<button
									type="button"
									class="flex size-tap shrink-0 cursor-grab touch-none items-center justify-center text-muted"
									aria-label={commonTexts.move(account.name)}
									{@attach sortHandle(accountIndex, {
										items: sortItems(`[data-sort-account="${key}"]`),
										onmove: (from, to) => moveAccount(key, from, to)
									})}
								>
									<Icon name="grip" size={22} />
								</button>
							</li>
						{/each}
						{#if group.accounts.length === 0}
							<li class="flex min-h-row items-center px-4 text-body text-muted">{t.noneYet}</li>
						{/if}
					</ul>
				</section>
			{/each}
			<p class="px-4 text-footnote text-muted">
				{t.orderHint}
			</p>
		</div>
	{:else}
		<section class="mb-8 px-1" aria-label={t.total}>
			<HeroAmount cents={data.netWorthCents} testid="accounts-total" />
			<p class="mt-0.5 text-callout text-muted">{t.totalHint}</p>
		</section>

		<div class="gap-x-8 lg:columns-2">
			{#each data.groups as group (group.bank?.id ?? 'none')}
				<div class="break-inside-avoid pb-8" data-testid="bank-group">
					<List header={group.bank?.name ?? commonTexts.noBank} heading="section">
						{#snippet aside()}
							<Amount cents={group.totalCents} class="text-right text-subhead text-muted" />
						{/snippet}
						{#each group.accounts as account (account.id)}
							<ListRow
								href={account.type === 'asset' || account.type === 'loan'
									? `/vermoegen/${account.id}`
									: `/konten/${account.id}`}
								dimmed={account.archived}
								title={account.name}
								subtitle={subtitle(account)}
							>
								{#snippet leading()}
									{#if group.bank}
										<IconBadge
											shape="square"
											text={group.bank.short ?? group.bank.name.slice(0, 2).toUpperCase()}
											color={group.bank.color}
										/>
									{:else}
										<IconBadge shape="square" icon="wallet" />
									{/if}
								{/snippet}
								{#snippet trailing()}
									<Amount
										cents={account.valueCents}
										tone={account.valueCents < 0 ? 'signed' : 'plain'}
										class="font-semibold"
									/>
								{/snippet}
							</ListRow>
						{/each}
						{#if group.bank}
							<ListRow
								href={`/konten/neu?bank=${group.bank.id}`}
								sheet
								chevron={false}
								title={t.accountAt(group.bank.name)}
							>
								{#snippet leading()}<span
										class="flex size-9 items-center justify-center text-accent"
										><Icon name="plus" size={22} /></span
									>{/snippet}
							</ListRow>
							{#if group.accounts.length === 0}
								<ListRow title={t.noneAtBank} dimmed />
							{/if}
						{/if}
					</List>
				</div>
			{/each}
		</div>
	{/if}
</Screen>
