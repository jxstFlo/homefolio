<script lang="ts">
	import { APP_NAME } from '#lib/app-name.ts';
	import { t as accountsTexts } from '#lib/i18n/accounts/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t } from '#lib/i18n/auth/index.ts';
	import { enhance } from '$app/forms';
	import Button from '#lib/components/ui/Button.svelte';
	import List from '#lib/components/ui/List.svelte';
	import Picker from '#lib/components/ui/Picker.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { ACCOUNT_TYPE_LABELS } from '#lib/domain/accounts.ts';
	import { cents, formatCents } from '#lib/money/index.ts';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
	const value = (key: string, fallback = '') => {
		const entry = form?.values?.[key];
		return typeof entry === 'string' ? entry : fallback;
	};
	const types = Object.entries(ACCOUNT_TYPE_LABELS).map(([type, label]) => ({
		value: type,
		label
	}));
</script>

<svelte:head>
	<title>{t.firstAccountPage} · {APP_NAME}</title>
</svelte:head>

<form method="POST" action="?/create" class="flex flex-1 flex-col" use:enhance>
	<p class="text-center text-footnote text-muted">{t.stepTwo}</p>
	<h1 class="mt-1 text-center text-large-title">{t.firstAccount}</h1>
	<p class="mt-2 mb-6 text-center text-body text-muted">
		{t.firstAccountHint}
	</p>

	<List>
		<TextField
			id="bankName"
			label={accountsTexts.bank}
			name="bankName"
			placeholder={t.bankExample}
			value={value('bankName')}
			required
			error={form?.errors?.bankName}
		/>
		<TextField
			id="accountName"
			label={commonTexts.account}
			name="accountName"
			value={value('accountName', accountsTexts.giro)}
			required
			error={form?.errors?.accountName}
		/>
		<Picker
			label={accountsTexts.accountType}
			name="type"
			options={types}
			value={value('type', 'checking')}
		/>
		<TextField
			id="openingBalance"
			label={t.currentBalance}
			name="openingBalance"
			amount
			suffix="€"
			placeholder={formatCents(cents(0), { symbol: false })}
			value={value('openingBalance')}
			required
			error={form?.errors?.openingBalance}
			hint={t.currentBalanceHint}
		/>
	</List>

	<div class="mt-auto space-y-2 pt-8">
		<Button type="submit">{commonTexts.createAccount}</Button>
		<Button href="/" variant="plain">{t.later}</Button>
	</div>
</form>
