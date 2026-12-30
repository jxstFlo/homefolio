<script lang="ts">
	import { ACCOUNT_NAME, APP_NAME } from '#lib/app-name.ts';
	import { t as appearanceTexts } from '#lib/i18n/appearance/index.ts';
	import { t as securitiesTexts } from '#lib/i18n/securities/index.ts';
	import { t as feedbackTexts } from '#lib/i18n/feedback/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t as templatesTexts } from '#lib/i18n/templates/index.ts';
	import { t as authTexts } from '#lib/i18n/auth/index.ts';
	import { language, LANGUAGE_NAMES, LANGUAGES } from '#lib/i18n/language.ts';
	import { t } from '#lib/i18n/settings/index.ts';
	import { enhance } from '$app/forms';
	import Logo from '#lib/components/Logo.svelte';
	import ActionSheet from '#lib/components/ui/ActionSheet.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import List from '#lib/components/ui/List.svelte';
	import ListRow from '#lib/components/ui/ListRow.svelte';
	import Picker from '#lib/components/ui/Picker.svelte';
	import { START_TABS } from '#lib/start-tab.ts';
	import Screen from '#lib/components/ui/Screen.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import Sheet from '#lib/components/ui/Sheet.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import Toggle from '#lib/components/ui/Toggle.svelte';
	import { APP_ICON_LABELS, APP_ICONS } from '#lib/app-icon.ts';
	import { ACCENT_PRESETS, contrast, similarMeaning } from '#lib/ui/accent.ts';
	import { pickAccent, shownAccent } from '#lib/ui/accent-pick.svelte.ts';
	import { ENCRYPTED_MAGIC, isEncryptedBackup } from '#lib/backup-format.ts';
	import { formatDateTime } from '#lib/dates.ts';
	import { privacy, rememberPrivacy } from '#lib/privacy.svelte.ts';
	import { askToReveal } from '#lib/ui/reveal.svelte.ts';
	import { toastError, updateInPlace } from '#lib/ui/forms.ts';
	import type { SubmitFunction } from '$app/forms';
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { LOCK_AFTER_LABELS, LOCK_AFTER_VALUES } from '#lib/app-lock.ts';
	import { passkeyMessage, passkeysSupported, registerPasskey } from '#lib/ui/passkeys.ts';
	import { disablePush, enablePush, pushState, type PushState } from '#lib/ui/push.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let backupRunning = $state(false);
	let passwordOpen = $state(false);
	let restoreOpen = $state(false);
	let confirmRestore = $state(false);
	let restoring = $state(false);
	let restoreProtected = $state(false);
	let copyOpen = $state(false);
	let copyChecking = $state(false);
	let copyTicket = $state<string | null>(null);
	let copyReady = $state(false);
	let copyExpired = $state(false);
	let device = $state<(typeof data.devices)[number] | null>(null);
	let confirmOthers = $state(false);
	let languageForm: HTMLFormElement;
	const languageOptions = LANGUAGES.map((value) => ({ value, label: LANGUAGE_NAMES[value] }));
	let themeForm: HTMLFormElement;
	let iconForm: HTMLFormElement;
	let preferencesForm: HTMLFormElement;
	const startTabOptions = START_TABS.map((tab) => ({ value: tab.value, label: tab.label }));
	let lockForm: HTMLFormElement;
	const lockOptions = LOCK_AFTER_VALUES.map((value) => ({
		value,
		label: LOCK_AFTER_LABELS[value]
	}));
	/* svelte-ignore state_referenced_locally */
	let openPrivate = $state(data.openPrivate);
	const saveLock = () => setTimeout(() => lockForm.requestSubmit());

	/** Switching it off would show the amounts without Face ID, so that is asked for first. */
	function changeOpenPrivate(on: boolean) {
		if (on || !privacy.on) return saveLock();
		openPrivate = true;
		void askToReveal(data, () => {
			openPrivate = false;
			saveLock();
		});
	}
	let copyReminderForm: HTMLFormElement;
	let copyReminder = $state('on');
	let othersForm: HTMLFormElement;
	let deviceForm: HTMLFormElement;
	let deviceId = $state('');

	/* svelte-ignore state_referenced_locally */
	let theme = $state<'auto' | 'light' | 'dark'>(data.theme);
	const themes = [
		{ value: 'auto', label: securitiesTexts.automatic },
		{ value: 'light', label: t.light },
		{ value: 'dark', label: t.dark }
	] as const;

	const accent = $derived(shownAccent(data.accent));
	const ownAccent = $derived(
		accent !== null && !ACCENT_PRESETS.some((preset) => preset.value === accent)
	);
	const accentMeaning = $derived(accent ? similarMeaning(accent) : null);
	const checkColor = (color: string) => (contrast(color, '#ffffff') < 2.5 ? '#1d1d1f' : '#ffffff');
	const accountOptions = $derived(data.accounts.map((a) => ({ value: a.id, label: a.name })));

	/** Settings apply immediately, like on the iPhone – a toast confirms. */
	function saved(message = feedbackTexts.saved, onDone?: () => void): SubmitFunction {
		return () => async (answer) => {
			const { result } = answer;
			if (result.type === 'error') return toastError(result);
			await updateInPlace(answer, { reset: false });
			if (result.type === 'success') {
				if (message) toast(message);
				onDone?.();
			} else if (result.type === 'failure') {
				toast(appearanceTexts.notSaved, { kind: 'error' });
			}
		};
	}

	// Face ID / passkeys
	let canUsePasskeys = $state(false);
	let passkeyBusy = $state(false);
	let passkey = $state<(typeof data.passkeys)[number] | null>(null);
	let passkeyForm: HTMLFormElement;
	let passkeyId = $state('');

	async function addPasskey() {
		passkeyBusy = true;
		try {
			await registerPasskey();
			await refreshAll();
			toast(t.faceIdReady);
		} catch (error) {
			const message = passkeyMessage(error);
			if (message) toast(message, { kind: 'error' });
		} finally {
			passkeyBusy = false;
		}
	}

	// Push notifications
	let push = $state<PushState | 'loading'>('loading');
	let pushForm: HTMLFormElement;

	async function togglePush(on: boolean) {
		try {
			push = on ? await enablePush() : await disablePush();
			await refreshAll();
			if (push === 'on') toast(t.notificationsOn);
			else if (push === 'denied') {
				toast(t.notificationsBlocked, { kind: 'error' });
			}
		} catch {
			toast(t.notificationsFailed, { kind: 'error' });
			push = await pushState();
		}
	}

	async function testPush() {
		const response = await fetch('/api/push/test', { method: 'POST' });
		const result = (await response.json()) as { sent: number };
		toast(result.sent > 0 ? t.testSent : t.testRefused, {
			kind: result.sent > 0 ? 'ok' : 'error'
		});
	}

	onMount(() => {
		canUsePasskeys = passkeysSupported();
		pushState()
			.then((state) => (push = state))
			.catch(() => (push = 'unsupported'));
	});

	// Shortcut access keys
	let tokenOpen = $state(false);
	let token = $state<(typeof data.apiTokens)[number] | null>(null);
	let tokenForm: HTMLFormElement;
	let tokenId = $state('');
	let copied = $state(false);
	$effect(() => {
		if (form?.newToken) tokenOpen = true;
	});

	async function copyToken(value: string) {
		try {
			await navigator.clipboard.writeText(value);
			copied = true;
		} catch {
			copied = false;
		}
	}

	// Messages from the server reopen the sheet they belong to.
	$effect(() => {
		if (form?.passwordErrors) passwordOpen = true;
		if (form?.restoreError) restoreOpen = true;
		if (form?.restoreNeedsPassword) restoreProtected = true;
		if (form?.copyError) copyOpen = true;
	});

	function openCopy() {
		copyTicket = null;
		copyExpired = false;
		copyOpen = true;
	}

	/** The password is checked first, then the file comes from an ordinary link. */
	const requestCopy: SubmitFunction = () => {
		copyChecking = true;
		copyExpired = false;
		return async (answer) => {
			const { result } = answer;
			copyChecking = false;
			if (result.type === 'error') return toastError(result);
			await updateInPlace(answer, { reset: result.type === 'success' });
			if (result.type === 'success') copyTicket = String(result.data?.copyTicket);
		};
	};

	/**
	 * First asks whether the server still knows the request (five minutes, not after a restart), then
	 * the same tap goes on to the file. Its download has no end the page could see; a moment later
	 * its date is in the list.
	 */
	async function saveCopy(event: MouseEvent & { currentTarget: HTMLAnchorElement }) {
		const link = event.currentTarget;
		if (!copyReady) {
			event.preventDefault();
			if (copyChecking) return;
			copyChecking = true;
			copyExpired = false;
			const answer = await fetch(link.href, { method: 'HEAD' }).catch(() => null);
			copyChecking = false;
			if (answer?.status === 204) {
				copyReady = true;
				link.click();
			} else if (answer?.status === 403 || answer?.redirected) {
				// redirected: signed out in the meantime
				copyTicket = null;
				copyExpired = true;
			} else {
				const text = answer ? feedbackTexts.failed : t.unreachable;
				toast(text, { kind: 'error' });
			}
			return;
		}
		copyReady = false;
		setTimeout(() => {
			copyOpen = false;
			void refreshAll();
		}, 3000);
	}

	/** Asks for the password only when the chosen file needs one (older backups do not). */
	async function checkRestoreFile(event: Event & { currentTarget: HTMLInputElement }) {
		const file = event.currentTarget.files?.[0];
		const start = await file?.slice(0, ENCRYPTED_MAGIC.length).arrayBuffer();
		restoreProtected = start !== undefined && isEncryptedBackup(new Uint8Array(start));
	}

	/** Without a page load, so that the chosen file is still there after a wrong password. */
	const submitRestore: SubmitFunction = () => {
		restoring = true;
		return async (answer) => {
			const { result } = answer;
			// everything is different now: load the app anew
			if (result.type === 'redirect') return location.assign(result.location);
			restoring = false;
			if (result.type === 'error') return toastError(result);
			await updateInPlace(answer, { reset: false });
		};
	};

	const passwordErrors = $derived((form?.passwordErrors ?? {}) as Record<string, string>);
</script>

<Screen title={navigationTexts.settings} back={{ href: '/mehr', label: navigationTexts.more }}>
	<div class="space-y-8">
		<form
			bind:this={languageForm}
			method="POST"
			action="?/language"
			use:enhance={saved('')}
			data-testid="language"
		>
			<List footer={t.languageHint}>
				<Picker
					label={t.language}
					name="language"
					options={languageOptions}
					value={language()}
					onchange={() => setTimeout(() => languageForm.requestSubmit())}
				/>
			</List>
		</form>

		<form bind:this={themeForm} method="POST" action="?/theme" use:enhance={saved()}>
			<List header={t.appearance} footer={t.appearanceHint}>
				<li class="p-3">
					<Segmented
						options={themes}
						bind:value={theme}
						label={t.theme}
						name="theme"
						onchange={() => setTimeout(() => themeForm.requestSubmit())}
					/>
				</li>
			</List>
			{#if form?.themeError}
				<p class="px-4 pt-1 text-footnote text-negative" role="alert">{form.themeError}</p>
			{/if}
		</form>

		<List
			header={commonTexts.color}
			footer={[accentMeaning && t.similarColor(accentMeaning), t.colorHint]
				.filter(Boolean)
				.join(' ')}
			testid="accent"
		>
			<li class="grid grid-cols-6 p-3">
				{#each ACCENT_PRESETS as preset (preset.name)}
					<label class="flex min-h-tap cursor-pointer items-center justify-center">
						<input
							type="radio"
							name="preset"
							class="peer sr-only"
							checked={accent === preset.value}
							onchange={() => pickAccent(preset.value)}
						/>
						<span
							class="press relative flex size-10 items-center justify-center rounded-full ring-offset-2 ring-offset-surface peer-focus-visible:ring-2 peer-focus-visible:ring-accent"
							style:background-color={preset.color}
							style:color={checkColor(preset.color)}
						>
							{#if accent === preset.value}<Icon name="check" size={20} />{/if}
						</span>
						<span class="sr-only">{preset.name}</span>
					</label>
				{/each}
			</li>
			<li class="relative flex min-h-row items-center justify-between gap-3 px-4">
				<span class="text-body" aria-hidden="true">{t.ownColor}</span>
				<span
					class={[
						'flex size-8 items-center justify-center rounded-full',
						!ownAccent &&
							'bg-[conic-gradient(#ff5f57,#ffbd2e,#28c840,#30b0c7,#5e5ce6,#e0459b,#ff5f57)]'
					]}
					style:background-color={ownAccent ? accent : undefined}
					style:color={ownAccent && accent ? checkColor(accent) : undefined}
					aria-hidden="true"
				>
					{#if ownAccent}<Icon name="check" size={18} />{/if}
				</span>
				<input
					type="color"
					class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
					aria-label={t.ownColor}
					value={accent ?? ACCENT_PRESETS[0].color}
					oninput={(event) => pickAccent(event.currentTarget.value, 600)}
					onchange={(event) => pickAccent(event.currentTarget.value, 150)}
				/>
			</li>
		</List>

		<form bind:this={iconForm} method="POST" action="?/appIcon" use:enhance={saved()}>
			<List header={t.appIcon} footer={t.appIconHint} testid="app-icon">
				<li class="grid grid-cols-3 gap-2 p-3">
					{#each APP_ICONS as icon (icon)}
						<label
							class="flex cursor-pointer flex-col items-center gap-2 rounded-lg py-2 text-footnote text-muted has-checked:font-semibold has-checked:text-fg has-focus-visible:ring-2 has-focus-visible:ring-accent"
						>
							<input
								type="radio"
								name="icon"
								value={icon}
								class="peer sr-only"
								checked={data.appIcon === icon}
								onchange={() => iconForm.requestSubmit()}
							/>
							<span
								class="press relative rounded-[24%] p-1 ring-2 ring-transparent peer-checked:ring-accent"
							>
								<Logo {icon} size={64} class="block" />
							</span>
							{APP_ICON_LABELS[icon]}
						</label>
					{/each}
				</li>
			</List>
		</form>

		<form
			bind:this={preferencesForm}
			method="POST"
			action="?/preferences"
			use:enhance={saved()}
			data-testid="preferences"
			class="space-y-8"
		>
			<List header={t.start} footer={t.startHint}>
				<Picker
					label={t.startTab}
					name="startTab"
					options={startTabOptions}
					value={data.startTab}
					onchange={() => setTimeout(() => preferencesForm.requestSubmit())}
				/>
			</List>
			<List header={t.booking} footer={t.bookingHint}>
				<Picker
					label={templatesTexts.defaultAccount}
					name="defaultAccountId"
					options={accountOptions}
					value={data.defaultAccountId ?? ''}
					noneLabel={t.automaticAccount}
					onchange={() => setTimeout(() => preferencesForm.requestSubmit())}
				/>
				<Toggle
					label={t.autoBook}
					hint={t.autoBookHint}
					name="recurringAutoBook"
					checked={data.recurringAutoBook}
					onchange={() => preferencesForm.requestSubmit()}
				/>
				<Toggle
					label={t.autoPrices}
					name="priceFetchEnabled"
					checked={data.priceFetchEnabled}
					onchange={() => preferencesForm.requestSubmit()}
				/>
			</List>
			<List header={commonTexts.insights} footer={t.fundDataHint}>
				<Toggle
					label={t.loadFundData}
					name="fundDataEnabled"
					checked={data.fundDataEnabled}
					onchange={() => preferencesForm.requestSubmit()}
				/>
			</List>
		</form>

		<List header={t.faceIdSignIn} footer={t.faceIdSignInHint} testid="passkeys">
			{#each data.passkeys as entry (entry.id)}
				<ListRow
					title={entry.deviceLabel ?? t.passkey}
					subtitle={[
						t.setUpOn(formatDateTime(entry.createdAt)),
						entry.lastUsedAt && t.lastOn(formatDateTime(entry.lastUsedAt))
					]
						.filter(Boolean)
						.join(' · ')}
					onclick={() => (passkey = entry)}
					chevron={false}
				>
					{#snippet leading()}<Icon name="key" size={22} class="text-accent" />{/snippet}
				</ListRow>
			{/each}
			{#if canUsePasskeys}
				<ListRow
					title={passkeyBusy ? t.settingUp : t.setUpFaceId}
					onclick={passkeyBusy ? undefined : addPasskey}
					chevron={false}
				>
					{#snippet leading()}<Icon name="plus" size={22} class="text-accent" />{/snippet}
				</ListRow>
			{:else}
				<ListRow title={t.noPasskeys} dimmed />
			{/if}
		</List>
		<form
			bind:this={passkeyForm}
			method="POST"
			action="?/deletePasskey"
			use:enhance={saved(t.passkeyRemoved)}
			hidden
		>
			<input type="hidden" name="id" value={passkeyId} />
		</form>

		<form
			bind:this={lockForm}
			method="POST"
			action="?/appLock"
			use:enhance={saved(feedbackTexts.saved, () => {
				// from now on this device remembers whether the amounts are shown
				if (!openPrivate) rememberPrivacy();
			})}
			data-testid="app-lock"
		>
			<List header={t.appLock} footer={t.appLockHint}>
				<Picker
					label={t.lockAfter}
					name="lockAfter"
					options={lockOptions}
					value={data.lockAfter}
					onchange={saveLock}
				/>
				<Toggle
					label={t.openPrivate}
					hint={t.openPrivateHint}
					name="openPrivate"
					bind:checked={openPrivate}
					onchange={changeOpenPrivate}
				/>
			</List>
		</form>

		<form bind:this={pushForm} method="POST" action="?/pushSettings" use:enhance={saved()}>
			<List
				header={t.notifications}
				footer={push === 'needs-install'
					? t.pushNeedsInstall
					: push === 'denied'
						? t.pushDenied
						: t.pushHint}
				testid="push"
			>
				{#if push === 'on' || push === 'off'}
					<Toggle
						label={t.onThisDevice}
						checked={push === 'on'}
						onchange={(on) => togglePush(on)}
						testid="push-device"
					/>
				{:else}
					<ListRow
						title={push === 'loading'
							? t.checking
							: push === 'needs-install'
								? t.addToHomeScreenFirst
								: push === 'denied'
									? t.blockedInSettings
									: t.notPossibleHere}
						dimmed
					/>
				{/if}
				<Toggle
					label={t.budgetWarnings}
					hint={t.budgetWarningsHint}
					name="budget"
					checked={data.push.budget}
					onchange={() => pushForm.requestSubmit()}
				/>
				<Toggle
					label={t.dueOrders}
					hint={t.dueOrdersHint}
					name="recurring"
					checked={data.push.recurring}
					onchange={() => pushForm.requestSubmit()}
				/>
				<Toggle
					label={t.rateEnds}
					hint={t.rateEndsHint}
					name="interest"
					checked={data.push.interest}
					onchange={() => pushForm.requestSubmit()}
				/>
				{#if data.push.devices > 0}
					<ListRow
						title={t.sendTest}
						subtitle={t.devicesSignedIn(data.push.devices)}
						onclick={testPush}
						chevron={false}
					/>
				{/if}
			</List>
		</form>

		<List header={t.shortcuts} footer={t.shortcutsHint} testid="api-tokens">
			{#each data.apiTokens as entry (entry.id)}
				<ListRow
					title={entry.name}
					subtitle={entry.lastUsedAt
						? t.lastUsed(formatDateTime(entry.lastUsedAt))
						: t.createdOn(formatDateTime(entry.createdAt))}
					onclick={() => (token = entry)}
					chevron={false}
				>
					{#snippet leading()}<Icon name="key" size={22} class="text-accent" />{/snippet}
				</ListRow>
			{/each}
			{#if data.walletAt}
				<ListRow title={t.lastPhonePayment}>
					{#snippet trailing()}<span class="text-muted tabular-nums" data-testid="wallet-last"
							>{formatDateTime(data.walletAt!)}</span
						>{/snippet}
				</ListRow>
			{/if}
			<li>
				<form method="POST" action="?/createToken" use:enhance={saved('')}>
					<input type="hidden" name="name" value={t.shortcutName} />
					<button
						type="submit"
						class="flex w-full items-stretch row-press pl-4 text-left text-accent"
					>
						<span class="flex items-center pr-3"><Icon name="plus" size={22} /></span>
						<span class="row-sep flex min-h-row flex-1 items-center pr-4 text-body">
							{t.createKey}
						</span>
					</button>
				</form>
			</li>
		</List>
		<form
			bind:this={tokenForm}
			method="POST"
			action="?/deleteToken"
			use:enhance={saved(t.keyDeleted)}
			hidden
		>
			<input type="hidden" name="id" value={tokenId} />
		</form>

		<List
			header={t.backups}
			anchor="datensicherung"
			footer={t.backupHint(data.backup.retentionDays)}
		>
			<ListRow title={t.lastBackup}>
				{#snippet trailing()}<span class="text-muted tabular-nums" data-testid="backup-latest"
						>{data.backup.latest ? formatDateTime(data.backup.latest.createdAt) : t.noneYet}</span
					>{/snippet}
			</ListRow>
			<ListRow title={t.existingBackups}>
				{#snippet trailing()}<span class="text-muted tabular-nums" data-testid="backup-count"
						>{data.backup.count}</span
					>{/snippet}
			</ListRow>
			{#if data.backup.problem}
				<ListRow>
					<span class="flex items-start gap-2 text-subhead text-negative" role="alert">
						<Icon name="alert" size={20} class="mt-0.5 shrink-0" />
						<span>
							{t.backupProblem(data.backup.problem.title, data.backup.problem.reason)}
						</span>
					</span>
				</ListRow>
			{/if}
			<li>
				<form
					method="POST"
					action="?/backup"
					use:enhance={() => {
						backupRunning = true;
						return async (answer) => {
							const { result } = answer;
							backupRunning = false;
							if (result.type === 'error') return toastError(result);
							await updateInPlace(answer);
							if (result.type === 'success') toast(t.backupDone);
						};
					}}
				>
					<button
						type="submit"
						class="flex w-full items-stretch row-press pl-4 text-left text-accent disabled:opacity-50"
						disabled={backupRunning}
					>
						<span class="flex items-center pr-3"><Icon name="shield" size={22} /></span>
						<span class="row-sep flex min-h-row flex-1 items-center pr-4 text-body">
							{backupRunning ? t.backupRunning : t.backUpNow}
						</span>
					</button>
				</form>
			</li>
			<li>
				<button
					type="button"
					class="flex w-full items-stretch row-press pl-4 text-left text-accent"
					onclick={openCopy}
				>
					<span class="flex items-center pr-3"><Icon name="archive" size={22} /></span>
					<span class="row-sep flex min-h-row flex-1 items-center pr-4 text-body"
						>{t.downloadBackupMore}</span
					>
				</button>
			</li>
			<ListRow title={t.lastCopy}>
				{#snippet trailing()}<span class="text-muted tabular-nums" data-testid="backup-copy"
						>{data.backup.copyAt ? formatDateTime(data.backup.copyAt) : t.noneYet}</span
					>{/snippet}
			</ListRow>
			<Toggle
				label={t.remindOfCopy}
				hint={t.onceAMonth}
				checked={data.backup.copyReminder}
				onchange={(on) => {
					copyReminder = on ? 'on' : 'off';
					setTimeout(() => copyReminderForm.requestSubmit());
				}}
				testid="copy-reminder"
			/>
			<ListRow title={t.restoreBackupMore} onclick={() => (restoreOpen = true)}>
				{#snippet leading()}<Icon name="undo" size={22} class="text-negative" />{/snippet}
			</ListRow>
		</List>
		<form
			bind:this={copyReminderForm}
			method="POST"
			action="?/copyReminder"
			use:enhance={saved()}
			hidden
		>
			<input type="hidden" name="copyReminder" value={copyReminder} />
		</form>
		{#if form?.backupError}
			<p class="-mt-6 px-4 text-footnote text-negative" role="alert">{form.backupError}</p>
		{/if}

		<List header={t.automaticTasks}>
			{#each data.jobs as job (job.name)}
				<ListRow>
					<span class="block text-body">{job.label}</span>
					<span
						class={[
							'block text-subhead tabular-nums',
							job.status === 'error' ? 'text-negative' : 'text-muted'
						]}
					>
						{job.startedAt ? formatDateTime(job.startedAt) : t.neverRun}
					</span>
					{#if job.status === 'error'}
						<span class="block text-subhead text-negative">{t.taskError(job.message ?? '')}</span>
					{/if}
				</ListRow>
			{/each}
		</List>

		<List header={t.export} footer={t.exportHint}>
			<li>
				<a
					href="/einstellungen/export/buchungen.csv"
					download
					data-sveltekit-reload
					class="flex min-h-row items-center row-press px-4 text-body text-accent"
					>{t.bookingsCsv}</a
				>
			</li>
			<li>
				<a
					href="/einstellungen/export/daten.json"
					download
					data-sveltekit-reload
					class="row-sep flex min-h-row items-center row-press px-4 text-body text-accent"
					>{t.dataJson}</a
				>
			</li>
		</List>

		<List header={t.devices} testid="devices">
			{#each data.devices as entry (entry.id)}
				<ListRow
					title={`${entry.label}${entry.current ? ` · ${t.thisDevice}` : ''}`}
					subtitle={t.lastActive(formatDateTime(entry.lastSeenAt))}
					onclick={entry.current ? undefined : () => (device = entry)}
					chevron={false}
				>
					{#snippet trailing()}
						{#if !entry.current}<span class="text-subhead text-negative">{authTexts.signOut}</span
							>{/if}
					{/snippet}
				</ListRow>
			{/each}
			{#if data.devices.length > 1}
				<ListRow title={t.signOutOthers} onclick={() => (confirmOthers = true)} chevron={false} />
			{/if}
		</List>
		<form
			bind:this={deviceForm}
			method="POST"
			action="?/signOutDevice"
			use:enhance={saved(t.deviceSignedOut)}
			hidden
		>
			<input type="hidden" name="id" value={deviceId} />
		</form>
		<form
			bind:this={othersForm}
			method="POST"
			action="?/signOutOthers"
			use:enhance={saved(t.othersSignedOut)}
			hidden
		></form>

		<List header={t.signIn} footer={t.staysSignedIn}>
			<ListRow title={t.changePassword} onclick={() => (passwordOpen = true)}>
				{#snippet leading()}<Icon name="lock" size={22} class="text-accent" />{/snippet}
			</ListRow>
			<li>
				<form method="POST" action="/logout">
					<button
						type="submit"
						class="flex w-full items-stretch row-press pl-4 text-left text-negative"
					>
						<span class="flex items-center pr-3"><Icon name="logout" size={22} /></span>
						<span class="row-sep flex min-h-row flex-1 items-center pr-4 text-body"
							>{authTexts.signOut}</span
						>
					</button>
				</form>
			</li>
		</List>

		<p class="text-center text-footnote text-muted">
			{APP_NAME} · {t.version} <span data-testid="app-version">{data.version}</span>
		</p>
	</div>
</Screen>

{#if passwordOpen}
	<Sheet title={t.changePassword} onclose={() => (passwordOpen = false)}>
		<form
			id="password-form"
			method="POST"
			action="?/password"
			use:enhance={saved(t.passwordChanged, () => (passwordOpen = false))}
		>
			<input
				type="text"
				name="username"
				value={ACCOUNT_NAME}
				autocomplete="username"
				class="hidden"
				readonly
			/>
			<List>
				<TextField
					id="currentPassword"
					label={t.currentPassword}
					name="currentPassword"
					type="password"
					autocomplete="current-password"
					required
					error={passwordErrors.currentPassword}
				/>
				<TextField
					id="newPassword"
					label={t.newPassword}
					name="password"
					type="password"
					autocomplete="new-password"
					required
					error={passwordErrors.password}
				/>
				<TextField
					id="newPasswordConfirm"
					label={t.repeatNewPassword}
					name="passwordConfirm"
					type="password"
					autocomplete="new-password"
					required
					error={passwordErrors.passwordConfirm}
				/>
			</List>
		</form>
		{#snippet footer()}
			<Button type="submit" form="password-form">{t.changePassword}</Button>
		{/snippet}
	</Sheet>
{/if}

{#if copyOpen}
	<Sheet title={t.downloadBackup} onclose={() => (copyOpen = false)}>
		{#if copyTicket}
			<p class="px-1 text-callout text-muted">
				{t.copyReady}
			</p>
		{:else}
			<p class="mb-4 px-1 text-callout text-muted">
				{t.copyEncrypted}
				<strong class="text-fg">{t.copyNeedsPassword}</strong>{t.copyOldPassword}
			</p>
			<form id="copy-form" method="POST" action="?/backupCopy" use:enhance={requestCopy}>
				<input
					type="text"
					name="username"
					value={ACCOUNT_NAME}
					autocomplete="username"
					class="hidden"
					readonly
				/>
				<List>
					<TextField
						id="copyPassword"
						label={authTexts.password}
						name="password"
						type="password"
						autocomplete="current-password"
						required
						error={copyExpired ? t.requestExpired : form?.copyError}
					/>
				</List>
			</form>
		{/if}
		{#snippet footer()}
			{#if copyTicket}
				<Button
					href={`/einstellungen/backup?freigabe=${copyTicket}`}
					download
					data-sveltekit-reload
					onclick={saveCopy}>{t.saveFile}</Button
				>
			{:else}
				<Button type="submit" form="copy-form" disabled={copyChecking}>
					{copyChecking ? t.preparing : commonTexts.next}
				</Button>
			{/if}
		{/snippet}
	</Sheet>
{/if}

{#if restoreOpen}
	<Sheet title={t.restoreBackup} onclose={() => (restoreOpen = false)}>
		<p class="mb-4 px-1 text-callout text-muted">
			{t.restoreReplaces} <strong>{t.restoreAll}</strong>
			{t.restoreHint}
		</p>
		<form
			id="restore-form"
			method="POST"
			action="?/restore"
			enctype="multipart/form-data"
			use:enhance={submitRestore}
		>
			<List>
				<li class="px-4 py-3">
					<label for="restore-file" class="block text-footnote text-muted">{t.backupFile}</label>
					<input
						id="restore-file"
						name="file"
						type="file"
						class="mt-1 block w-full text-body"
						required
						onchange={checkRestoreFile}
					/>
				</li>
				{#if restoreProtected}
					<TextField
						id="backupPassword"
						label={authTexts.password}
						name="backupPassword"
						type="password"
						autocomplete="current-password"
						required
						hint={t.backupPasswordHint}
					/>
				{/if}
				<Toggle label={t.replaceAll} bind:checked={confirmRestore} />
			</List>
			{#if form?.restoreError}
				<p class="px-4 pt-2 text-footnote text-negative" role="alert">{form.restoreError}</p>
			{/if}
		</form>
		{#snippet footer()}
			<Button
				type="submit"
				form="restore-form"
				variant="destructive"
				disabled={!confirmRestore || restoring}
			>
				{restoring ? t.restoring : t.restore}
			</Button>
		{/snippet}
	</Sheet>
{/if}

{#if device}
	{@const entry = device}
	<ActionSheet
		title={entry.label}
		message={t.deviceSignInAgain}
		actions={[
			{
				label: t.signOutDevice,
				destructive: true,
				run: () => {
					deviceId = entry.id;
					setTimeout(() => deviceForm.requestSubmit());
				}
			}
		]}
		onclose={() => (device = null)}
	/>
{/if}

{#if confirmOthers}
	<ActionSheet
		title={t.signOutOthersAsk}
		actions={[
			{ label: authTexts.signOut, destructive: true, run: () => othersForm.requestSubmit() }
		]}
		onclose={() => (confirmOthers = false)}
	/>
{/if}

{#if passkey}
	{@const entry = passkey}
	<ActionSheet
		title={entry.deviceLabel ?? t.passkey}
		message={t.passkeyRemoveHint}
		actions={[
			{
				label: t.removePasskey,
				destructive: true,
				run: () => {
					passkeyId = entry.id;
					setTimeout(() => passkeyForm.requestSubmit());
				}
			}
		]}
		onclose={() => (passkey = null)}
	/>
{/if}

{#if token}
	{@const entry = token}
	<ActionSheet
		title={entry.name}
		message={t.keyDeleteHint}
		actions={[
			{
				label: t.deleteKey,
				destructive: true,
				run: () => {
					tokenId = entry.id;
					setTimeout(() => tokenForm.requestSubmit());
				}
			}
		]}
		onclose={() => (token = null)}
	/>
{/if}

{#if tokenOpen && form?.newToken}
	<Sheet
		title={t.yourKey}
		onclose={() => {
			tokenOpen = false;
			copied = false;
		}}
	>
		<p class="mb-4 px-1 text-callout text-muted">
			{t.keyHint}
		</p>
		<p
			class="rounded-md bg-surface p-4 font-mono text-body break-all select-all"
			data-testid="new-token"
		>
			{form.newToken}
		</p>
		{#snippet footer()}
			<Button icon={copied ? 'check' : 'copy'} onclick={() => copyToken(String(form?.newToken))}>
				{copied ? t.copied : t.copy}
			</Button>
		{/snippet}
	</Sheet>
{/if}
