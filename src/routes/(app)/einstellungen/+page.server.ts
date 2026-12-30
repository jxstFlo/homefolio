import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { clearSessionCookie } from '#lib/server/auth/cookies.ts';
import { loginRateLimiter, tooManyAttempts } from '#lib/server/auth/rate-limit.ts';
import { deleteOtherSessions, deleteSessionById, listSessions } from '#lib/server/auth/sessions.ts';
import { changePassword, verifyLogin } from '#lib/server/auth/users.ts';
import { BackupPasswordError, createBackupKey, decryptBackup } from '#lib/server/backup-crypto.ts';
import { createBackupTicket, dropBackupTickets } from '#lib/server/backup-ticket.ts';
import { isEncryptedBackup } from '#lib/backup-format.ts';
import { fieldErrors, formObject } from '#lib/server/forms.ts';
import { restoreBackup, RestoreError } from '#lib/server/restore.ts';
import { PASSWORD_MIN_LENGTH } from '#lib/validation/limits.ts';
import { backupJob } from '../../../jobs/backup-daily.ts';
import { lastRun, runJob } from '../../../jobs/runner.ts';
import { getDb } from '#lib/server/db.ts';
import { getEnv } from '#lib/server/env.ts';
import { listAccounts } from '#lib/server/services/accounts.ts';
import { getSetting, setSetting, themeSchema } from '#lib/server/settings.ts';
import { isUuid } from '#lib/ids.ts';
import { APP_ICONS } from '#lib/app-icon.ts';
import { ACCENT_PATTERN } from '#lib/ui/accent.ts';
import { isStartTab } from '#lib/start-tab.ts';
import { LOCK_AFTER_VALUES } from '#lib/app-lock.ts';
import { unlockSession } from '#lib/server/auth/lock.ts';
import { deletePasskey, listPasskeys } from '#lib/server/auth/passkeys.ts';
import { createApiToken, deleteApiToken, listApiTokens } from '#lib/server/services/api-tokens.ts';
import { backupHealth, explainBackupError } from '#lib/server/services/backup-watch.ts';
import { countPushDevices } from '#lib/server/services/notifications.ts';
import { lastWalletPaymentAt } from '#lib/server/services/wallet-payments.ts';
import { jobDefinitions } from '../../../jobs/scheduler.ts';
import type { JobName } from '../../../jobs/runner.ts';

const JOB_LABELS: Record<JobName, string> = {
	get 'backup:daily'() {
		return t.backups;
	},
	get 'recurring:run'() {
		return t.recurringJob;
	},
	get 'snapshots:daily'() {
		return t.snapshotJob;
	},
	get 'prices:daily'() {
		return t.marketPrices;
	},
	get 'fx:daily'() {
		return t.exchangeRates;
	},
	get 'funds:monthly'() {
		return t.fundJob;
	},
	get 'notify:run'() {
		return t.notifications;
	}
};
import type { Actions, PageServerLoad } from './$types';
import { isLanguage } from '#lib/i18n/language.ts';
import { t } from '#lib/i18n/settings/index.ts';
import { t as authTexts } from '#lib/i18n/auth/index.ts';
import { t as formTexts } from '#lib/i18n/forms/index.ts';

const passwordSchema = z
	.object({
		currentPassword: z.string().min(1, { error: () => t.currentPasswordNeeded }),
		password: z
			.string()
			.min(PASSWORD_MIN_LENGTH, { error: () => authTexts.passwordTooShort(PASSWORD_MIN_LENGTH) })
			.max(200),
		passwordConfirm: z.string()
	})
	.refine((data) => data.password === data.passwordConfirm, {
		path: ['passwordConfirm'],
		error: () => authTexts.passwordsDiffer
	});

export const load: PageServerLoad = ({ locals }) => {
	const env = getEnv();
	const db = getDb();
	const backups = backupHealth(db, env.backupDir);
	return {
		accounts: listAccounts(db).map((account) => ({ id: account.id, name: account.name })),
		devices: listSessions(db, locals.user!.id).map((session) => ({
			id: session.id,
			label: session.deviceLabel ?? t.unknownDevice,
			lastSeenAt: session.lastSeenAt,
			current: session.id === locals.sessionId
		})),
		defaultAccountId: getSetting(db, 'default_account_id'),
		startTab: getSetting(db, 'start_tab'),
		lockAfter: getSetting(db, 'lock_after'),
		recurringAutoBook: getSetting(db, 'recurring_auto_book'),
		priceFetchEnabled: getSetting(db, 'price_fetch_enabled'),
		fundDataEnabled: getSetting(db, 'fund_data_enabled'),
		passkeys: listPasskeys(db, locals.user!.id),
		push: {
			budget: getSetting(db, 'push_budget_enabled'),
			recurring: getSetting(db, 'push_recurring_enabled'),
			interest: getSetting(db, 'push_interest_enabled'),
			devices: countPushDevices(db)
		},
		apiTokens: listApiTokens(db),
		walletAt: lastWalletPaymentAt(db),
		jobs: jobDefinitions.map((job) => {
			const run = lastRun(db, job.name);
			return {
				name: job.name,
				label: JOB_LABELS[job.name],
				status: run?.status ?? null,
				startedAt: run?.startedAt ?? null,
				message: run?.message ?? null
			};
		}),
		// The image is labelled with the full git commit; the first 7 characters are enough to compare.
		version: /^[0-9a-f]{40}$/.test(env.appVersion) ? env.appVersion.slice(0, 7) : env.appVersion,
		backup: {
			count: backups.count,
			retentionDays: env.backupRetentionDays,
			latest: backups.latest
				? { name: backups.latest.name, createdAt: backups.latest.createdAt.toISOString() }
				: null,
			problem: backups.problem,
			copyAt: getSetting(db, 'backup_copy_at'),
			copyReminder: getSetting(db, 'backup_copy_reminder')
		}
	};
};

export const actions: Actions = {
	theme: async ({ request }) => {
		const form = await request.formData();
		const parsed = themeSchema.safeParse(form.get('theme'));
		if (!parsed.success) return fail(400, { themeError: t.unknownTheme });
		setSetting(getDb(), 'theme', parsed.data);
		return { themeSaved: true };
	},

	/** For all devices and the notifications; open pages load anew (followLanguage). */
	language: async ({ request }) => {
		const value = (await request.formData()).get('language');
		if (!isLanguage(value)) return fail(400, { languageError: t.unknownLanguage });
		setSetting(getDb(), 'language', value);
		return { languageSaved: true };
	},

	/** Accent colour: #rrggbb, or empty for the blue of the design system. */
	accent: async ({ request }) => {
		const value = String((await request.formData()).get('accent') ?? '').toLowerCase();
		if (value && !ACCENT_PATTERN.test(value)) return fail(400, { accentError: t.unknownColor });
		setSetting(getDb(), 'accent_color', value || null);
		return { accentSaved: true };
	},

	appIcon: async ({ request }) => {
		const parsed = z.enum(APP_ICONS).safeParse((await request.formData()).get('icon'));
		if (!parsed.success) return fail(400, { iconError: t.unknownIcon });
		setSetting(getDb(), 'app_icon', parsed.data);
		return { iconSaved: true };
	},

	preferences: async ({ request }) => {
		const form = await request.formData();
		const db = getDb();
		const accountId = form.get('defaultAccountId');
		setSetting(db, 'default_account_id', isUuid(accountId) ? accountId : null);
		setSetting(db, 'recurring_auto_book', form.get('recurringAutoBook') === 'on');
		setSetting(db, 'price_fetch_enabled', form.get('priceFetchEnabled') === 'on');
		setSetting(db, 'fund_data_enabled', form.get('fundDataEnabled') === 'on');
		const startTab = form.get('startTab');
		if (isStartTab(startTab)) setSetting(db, 'start_tab', startTab);
		return { preferencesSaved: true };
	},

	appLock: async ({ request, locals }) => {
		const form = await request.formData();
		const value = z.enum(LOCK_AFTER_VALUES).safeParse(form.get('lockAfter'));
		if (!value.success) return fail(400, { lockError: t.chooseTime });
		const db = getDb();
		setSetting(db, 'lock_after', value.data);
		setSetting(db, 'open_private', form.get('openPrivate') === 'on');
		// Switching the lock on does not lock out the person who just did it.
		if (locals.sessionId) unlockSession(db, locals.sessionId);
		return { lockSaved: true };
	},

	password: async ({ request, locals }) => {
		const raw = formObject(await request.formData());
		const parsed = passwordSchema.safeParse(raw);
		if (!parsed.success) return fail(400, { passwordErrors: fieldErrors(parsed.error) });
		// an open session must not be a way around the limit of the login
		const attempts = `password:${locals.sessionId}`;
		const limit = loginRateLimiter.attempt(attempts);
		if (!limit.allowed) {
			return fail(429, {
				passwordErrors: { currentPassword: tooManyAttempts(limit) } as Record<string, string>
			});
		}
		const db = getDb();
		const changed = await changePassword(
			db,
			locals.user!.id,
			parsed.data.currentPassword,
			parsed.data.password
		);
		if (!changed)
			return fail(400, {
				passwordErrors: { currentPassword: t.currentPasswordWrong } as Record<string, string>
			});
		loginRateLimiter.clear();
		dropBackupTickets();
		// Whoever knew the old password is signed out everywhere else.
		deleteOtherSessions(db, locals.user!.id, locals.sessionId!);
		return { passwordChanged: true };
	},

	signOutDevice: async ({ request, locals }) => {
		const id = (await request.formData()).get('id');
		if (isUuid(id) && id !== locals.sessionId) deleteSessionById(getDb(), locals.user!.id, id);
		return { devicesChanged: true };
	},

	deletePasskey: async ({ request, locals }) => {
		const id = (await request.formData()).get('id');
		if (isUuid(id)) deletePasskey(getDb(), locals.user!.id, id);
		return { passkeyDeleted: true };
	},

	pushSettings: async ({ request }) => {
		const form = await request.formData();
		const db = getDb();
		setSetting(db, 'push_budget_enabled', form.get('budget') === 'on');
		setSetting(db, 'push_recurring_enabled', form.get('recurring') === 'on');
		setSetting(db, 'push_interest_enabled', form.get('interest') === 'on');
		return { pushSaved: true };
	},

	/** A new access key for iOS Shortcuts – the key is shown once and never again. */
	createToken: async ({ request }) => {
		const name = String((await request.formData()).get('name') ?? '').trim() || t.shortcut;
		if (name.length > 40) return fail(400, { tokenError: formTexts.tooLong(40) });
		const { token } = createApiToken(getDb(), name);
		return { newToken: token, newTokenName: name };
	},

	deleteToken: async ({ request }) => {
		const id = (await request.formData()).get('id');
		if (isUuid(id)) deleteApiToken(getDb(), id);
		return { tokenDeleted: true };
	},

	signOutOthers: ({ locals }) => {
		deleteOtherSessions(getDb(), locals.user!.id, locals.sessionId!);
		return { devicesChanged: true };
	},

	/**
	 * Step 1 of downloading a backup: checks the password of the app and keeps the key for the
	 * file ready. The server knows the password only as a hash, so it has to be typed here.
	 */
	backupCopy: async ({ request, locals }) => {
		const password = String((await request.formData()).get('password') ?? '');
		if (!password) return fail(400, { copyError: t.enterPassword });
		const attempts = `password:${locals.sessionId}`;
		const limit = loginRateLimiter.attempt(attempts);
		if (!limit.allowed) return fail(429, { copyError: tooManyAttempts(limit) });
		if (!(await verifyLogin(getDb(), password)))
			return fail(400, { copyError: authTexts.passwordWrong });
		loginRateLimiter.reset(attempts);
		return { copyTicket: createBackupTicket(locals.sessionId!, await createBackupKey(password)) };
	},

	/** Replaces all data with an uploaded backup file. */
	restore: async ({ request, cookies }) => {
		const form = await request.formData();
		const file = form.get('file');
		if (!(file instanceof File) || file.size === 0) {
			return fail(400, {
				restoreError: t.chooseBackupFile,
				restoreNeedsPassword: false
			});
		}
		try {
			let bytes = new Uint8Array(await file.arrayBuffer());
			if (isEncryptedBackup(bytes)) {
				const password = String(form.get('backupPassword') ?? '');
				if (!password)
					return fail(400, {
						restoreError: t.backupPasswordNeeded,
						restoreNeedsPassword: true
					});
				bytes = new Uint8Array(await decryptBackup(bytes, password));
			}
			restoreBackup(bytes);
		} catch (e) {
			if (e instanceof BackupPasswordError)
				return fail(400, { restoreError: e.message, restoreNeedsPassword: true });
			if (e instanceof RestoreError)
				return fail(400, { restoreError: e.message, restoreNeedsPassword: false });
			throw e;
		}
		// The restored data has its own password and devices: sign in again.
		loginRateLimiter.clear();
		clearSessionCookie(cookies);
		redirect(303, '/login?wiederhergestellt');
	},

	copyReminder: async ({ request }) => {
		const on = (await request.formData()).get('copyReminder') === 'on';
		setSetting(getDb(), 'backup_copy_reminder', on);
		return { copyReminderSaved: true };
	},

	backup: async () => {
		const env = getEnv();
		const db = getDb();
		const run = await runJob(db, 'backup:daily', () =>
			backupJob(db, {
				backupDir: env.backupDir,
				retentionDays: env.backupRetentionDays,
				kind: 'manuell'
			})
		);
		if (run.status === 'error') {
			return fail(500, {
				backupError: t.backupFailed(explainBackupError(run.message))
			});
		}
		return { backupCreated: true };
	}
};
