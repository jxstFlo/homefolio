// Watches over the nightly backup: is there a current one, and is there a copy outside the
// server? The answer comes from the backup files themselves, not only from the job list – so it
// also notices when the backup job never starts or the files are gone.
import { lastRun } from '../../../jobs/runner.ts';
import { listBackups, type BackupFile } from '#lib/db/backup.ts';
import type { Db } from '#lib/db/client.ts';
import { users } from '#lib/db/schema.ts';
import { addMonths, formatDateTime, toIsoDate } from '#lib/dates.ts';
import { getSetting, setSetting } from '#lib/server/settings.ts';
import type { Notification } from './notifications.ts';
import { t } from '#lib/i18n/backup/index.ts';

const HOUR_MS = 60 * 60 * 1000;
/** The backup runs every 24 hours; half a day of tolerance avoids false alarms. */
export const BACKUP_MAX_AGE_MS = 36 * HOUR_MS;
/** A backup takes seconds. After an hour "running" means: it was cut off (crash, power cut). */
const RUN_TIMEOUT_MS = HOUR_MS;

/** Place in the settings that all hints lead to. */
export const BACKUP_SETTINGS_URL = '/einstellungen#datensicherung';

export interface BackupProblem {
	kind: 'failed' | 'stale' | 'missing' | 'unreadable';
	title: string;
	/** One sentence: what is the state of the backups now. */
	text: string;
	/** Reason in plain words, if known. */
	reason: string | null;
}

export interface BackupHealth {
	latest: BackupFile | null;
	count: number;
	problem: BackupProblem | null;
}

/** Technical message of a failed backup → a reason the user can act on. */
export function explainBackupError(message: string | null): string | null {
	if (!message) return null;
	if (/disk is full|ENOSPC|no space/i.test(message)) return t.diskFull;
	if (/EACCES|EPERM|EROFS|permission|readonly|unable to open/i.test(message)) {
		return t.folderNotWritable;
	}
	if (/malformed|corrupt|not a database/i.test(message)) {
		return t.databaseDamaged;
	}
	// the message was stored in the language of that night
	const damaged = /^(?:Die Sicherung ist beschädigt|The backup is damaged): (.*)$/s.exec(message);
	return damaged ? t.fileDamaged(damaged[1]) : message;
}

function userSince(db: Db): string | null {
	return db.select({ createdAt: users.createdAt }).from(users).get()?.createdAt ?? null;
}

/** State of the backups. Never throws: a broken backup folder is a finding, not a crash. */
export function backupHealth(db: Db, backupDir: string, now: Date = new Date()): BackupHealth {
	const since = userSince(db);
	let backups: BackupFile[];
	try {
		backups = listBackups(backupDir);
	} catch (error) {
		console.error('[backup] folder cannot be read:', error);
		return {
			latest: null,
			count: 0,
			problem: since
				? {
						kind: 'unreadable',
						title: t.unreachable,
						text: t.folderNotReadable,
						reason: null
					}
				: null
		};
	}
	const latest = backups[0] ?? null;
	const health = { latest, count: backups.length };
	// before the first-run setup there is nothing to back up
	if (!since) return { ...health, problem: null };

	const state = latest ? t.latest(formatDateTime(latest.createdAt.toISOString())) : t.none;

	const run = lastRun(db, 'backup:daily');
	if (run) {
		const startedAt = new Date(run.startedAt).getTime();
		const cutOff = run.status === 'running' && now.getTime() - startedAt > RUN_TIMEOUT_MS;
		// the name of a backup has no milliseconds
		const newerBackup = latest !== null && latest.createdAt.getTime() > startedAt - 1000;
		if ((run.status === 'error' || cutOff) && !newerBackup) {
			return {
				...health,
				problem: {
					kind: 'failed',
					title: t.failed,
					text: state,
					reason: cutOff ? t.interrupted : explainBackupError(run.message)
				}
			};
		}
	}

	const reference = latest ? latest.createdAt.getTime() : new Date(since).getTime();
	if (now.getTime() - reference > BACKUP_MAX_AGE_MS) {
		return {
			...health,
			problem: {
				kind: latest ? 'stale' : 'missing',
				title: latest ? t.outdated : t.missing,
				text: state,
				reason: t.nightlyMissed
			}
		};
	}
	return { ...health, problem: null };
}

/**
 * Day from which the reminder to download a copy is due (`YYYY-MM-DD`), or null. Counted in
 * whole months from the last copy (or "Später", or the start of the app). A reminder that is
 * ignored comes back one month later with a new date.
 */
export function copyReminderDue(db: Db, now: Date = new Date()): string | null {
	if (!getSetting(db, 'backup_copy_reminder')) return null;
	const since = userSince(db);
	if (!since) return null;
	const reference = [
		since,
		getSetting(db, 'backup_copy_at'),
		getSetting(db, 'backup_copy_snoozed_at')
	]
		.filter((value): value is string => value !== null)
		.sort()
		.at(-1)!;
	const start = toIsoDate(new Date(reference));
	const today = toIsoDate(now);
	let due: string | null = null;
	for (let months = 1; addMonths(start, months) <= today; months++) due = addMonths(start, months);
	return due;
}

export function noteCopyDownloaded(db: Db, now: Date = new Date()): void {
	setSetting(db, 'backup_copy_at', now.toISOString());
}

export function snoozeCopyReminder(db: Db, now: Date = new Date()): void {
	setSetting(db, 'backup_copy_snoozed_at', now.toISOString());
}

/** Hint at the top of the main screens: a problem first, otherwise the monthly reminder. */
export interface BackupNotice {
	kind: 'problem' | 'copy';
	title: string;
	text: string;
	href: string;
}

export function backupNotice(
	db: Db,
	backupDir: string,
	now: Date = new Date()
): BackupNotice | null {
	const { problem } = backupHealth(db, backupDir, now);
	if (problem) {
		return {
			kind: 'problem',
			title: problem.title,
			text: [problem.reason, problem.text].filter(Boolean).join(' '),
			href: BACKUP_SETTINGS_URL
		};
	}
	if (copyReminderDue(db, now)) {
		return {
			kind: 'copy',
			title: t.copyDue,
			text: t.copyDueHint,
			href: BACKUP_SETTINGS_URL
		};
	}
	return null;
}

/** Push messages: a problem once a day until it is solved, the reminder once a month. */
export function backupNotifications(
	db: Db,
	backupDir: string,
	now: Date = new Date()
): Notification[] {
	const notice = backupNotice(db, backupDir, now);
	if (!notice) return [];
	return [
		{
			kind: 'backup',
			key:
				notice.kind === 'problem'
					? `problem:${toIsoDate(now)}`
					: `kopie:${copyReminderDue(db, now)}`,
			title: notice.title,
			body: notice.text,
			url: notice.href
		}
	];
}
