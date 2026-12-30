import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backupJob } from '../../../src/jobs/backup-daily.ts';
import { notifyJob } from '../../../src/jobs/notify-run.ts';
import { lastRun, runJob } from '../../../src/jobs/runner.ts';
import { createBackup } from '../../../src/lib/db/backup.ts';
import { createUser } from '../../../src/lib/server/auth/users.ts';
import {
	backupHealth,
	backupNotice,
	copyReminderDue,
	explainBackupError,
	noteCopyDownloaded,
	snoozeCopyReminder
} from '../../../src/lib/server/services/backup-watch.ts';
import { savePushSubscription } from '../../../src/lib/server/services/notifications.ts';
import { setSetting } from '../../../src/lib/server/settings.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
beforeEach(async () => {
	test = createTestDb();
	await createUser(test.db, 'test-passwort-123');
	userSince('2026-12-01T09:00:00.000Z');
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
	test.cleanup();
});

function userSince(iso: string) {
	test.db.$client.prepare('UPDATE users SET created_at = ?').run(iso);
}

/** A backup file from the given time, as the nightly job leaves it. */
function backupAt(iso: string) {
	const date = new Date(iso);
	createBackup(test.db.$client, test.backupDir, 'auto', date);
}

const at = (iso: string) => () => new Date(iso);
const failAt = (iso: string, message: string) =>
	runJob(
		test.db,
		'backup:daily',
		() => {
			throw new Error(message);
		},
		at(iso)
	);
const problemAt = (iso: string) => backupHealth(test.db, test.backupDir, new Date(iso)).problem;

describe('state of the backups', () => {
	it('is fine up to 36 hours after the last backup, then warns', () => {
		backupAt('2026-12-10T02:00:00Z');
		expect(problemAt('2026-12-11T01:59:00Z')).toBeNull();
		expect(problemAt('2026-12-11T14:00:00Z')).toBeNull(); // exactly 36 h
		// nothing was recorded at all: the job never started
		expect(problemAt('2026-12-11T14:01:00Z')).toMatchObject({
			kind: 'stale',
			text: 'Die letzte Sicherung ist vom 10.12.2026, 03:00.'
		});
	});

	it('warns at once when the last run failed, until a newer backup exists', async () => {
		backupAt('2026-12-10T02:00:00Z');
		await failAt('2026-12-11T02:00:00Z', 'database or disk is full');
		expect(problemAt('2026-12-11T07:00:00Z')).toEqual({
			kind: 'failed',
			title: 'Sicherung fehlgeschlagen',
			text: 'Die letzte Sicherung ist vom 10.12.2026, 03:00.',
			reason: 'Der Speicher auf dem Server ist voll.'
		});
		backupAt('2026-12-11T08:00:00Z');
		expect(problemAt('2026-12-11T08:01:00Z')).toBeNull();
	});

	it('treats a run that never ended as failed after an hour', () => {
		backupAt('2026-12-10T02:00:00Z');
		test.db.$client
			.prepare("INSERT INTO job_runs (id, job, started_at, status) VALUES ('r', ?, ?, 'running')")
			.run('backup:daily', '2026-12-11T02:00:00.000Z');
		expect(problemAt('2026-12-11T02:30:00Z')).toBeNull();
		expect(problemAt('2026-12-11T03:30:00Z')).toMatchObject({
			kind: 'failed',
			reason: 'Die Sicherung wurde unterbrochen.'
		});
	});

	it('notices that files are gone even if the job list says "ok"', async () => {
		await runJob(test.db, 'backup:daily', () => 'erstellt', at('2026-12-11T02:00:00Z'));
		expect(problemAt('2026-12-11T07:00:00Z')).toMatchObject({
			kind: 'missing',
			text: 'Es gibt noch keine Sicherung.'
		});
	});

	it('does not warn on a new installation in the first 36 hours or before the setup', () => {
		expect(problemAt('2026-12-02T20:00:00Z')).toBeNull();
		expect(problemAt('2026-12-02T21:01:00Z')?.kind).toBe('missing');
		test.db.$client.prepare('DELETE FROM users').run();
		expect(problemAt('2026-12-20T08:00:00Z')).toBeNull();
	});

	it('reports a folder that cannot be read instead of crashing every page', () => {
		const file = path.join(test.dir, 'kein-ordner');
		fs.writeFileSync(file, '');
		expect(backupHealth(test.db, file).problem?.kind).toBe('unreadable');
	});

	it('explains the usual errors in plain words', () => {
		expect(explainBackupError('ENOSPC: no space left on device')).toContain('voll');
		expect(explainBackupError('unable to open database file')).toContain('Sicherungsordner');
		expect(explainBackupError('database disk image is malformed')).toContain('beschädigt');
		expect(explainBackupError('etwas anderes')).toBe('etwas anderes');
	});
});

describe('a full disk', () => {
	/** SQLite refuses to grow the database file, exactly as with a full disk (SQLITE_FULL). */
	function fillDisk() {
		const pages = test.db.$client.pragma('page_count', { simple: true });
		test.db.$client.pragma(`max_page_count = ${pages}`);
		const insert = test.db.$client.prepare(
			"INSERT INTO settings (key, value) VALUES (hex(randomblob(16)), '1')"
		);
		expect(() => {
			for (let i = 0; i < 100_000; i++) insert.run();
		}).toThrow(/full/);
	}

	it('still runs the job and keeps its result when nothing can be recorded', async () => {
		fillDisk();
		for (let i = 0; i < 200; i++) {
			await runJob(test.db, 'fx:daily', () => 'ok');
		}
		const ran = vi.fn(() => {
			throw new Error('database or disk is full');
		});
		await runJob(test.db, 'backup:daily', ran, at('2026-12-11T02:00:00Z'));
		expect(ran).toHaveBeenCalledOnce();
		const stored = test.db.$client
			.prepare("SELECT count(*) AS n FROM job_runs WHERE job = 'backup:daily'")
			.get();
		expect(stored).toEqual({ n: 0 });
		expect(lastRun(test.db, 'backup:daily')?.status).toBe('error');
		expect(problemAt('2026-12-11T07:00:00Z')?.kind).toBe('failed');
	});
});

describe('monthly reminder to download a copy', () => {
	const due = (iso: string) => copyReminderDue(test.db, new Date(iso));

	it('is due one month after the last copy', () => {
		noteCopyDownloaded(test.db, new Date('2026-12-15T10:00:00Z'));
		expect(due('2027-01-14T10:00:00Z')).toBeNull();
		expect(due('2027-01-15T06:00:00Z')).toBe('2027-01-15');
	});

	it('counts from the start of the app when there never was a copy', () => {
		expect(due('2026-12-31T10:00:00Z')).toBeNull();
		expect(due('2027-01-01T10:00:00Z')).toBe('2027-01-01');
	});

	it('comes back every month while it is ignored, also at the end of a month', () => {
		noteCopyDownloaded(test.db, new Date('2027-01-31T10:00:00Z'));
		expect(due('2027-02-27T10:00:00Z')).toBeNull();
		expect(due('2027-02-28T10:00:00Z')).toBe('2027-02-28');
		expect(due('2027-03-30T10:00:00Z')).toBe('2027-02-28');
		expect(due('2027-03-31T10:00:00Z')).toBe('2027-03-31');
	});

	it('can be put off for a month and switched off', () => {
		snoozeCopyReminder(test.db, new Date('2027-01-05T10:00:00Z'));
		expect(due('2027-02-04T10:00:00Z')).toBeNull();
		expect(due('2027-02-05T10:00:00Z')).toBe('2027-02-05');
		setSetting(test.db, 'backup_copy_reminder', false);
		expect(due('2027-06-01T10:00:00Z')).toBeNull();
	});

	it('steps back behind a real problem', () => {
		const now = new Date('2027-01-10T10:00:00Z');
		expect(backupNotice(test.db, test.backupDir, now)?.kind).toBe('problem');
		backupAt('2027-01-10T02:00:00Z');
		expect(backupNotice(test.db, test.backupDir, now)?.kind).toBe('copy');
	});
});

describe('push messages about the backup', () => {
	const sent: string[] = [];
	const fetchImpl = async (url: string) => {
		sent.push(url);
		return { status: 201 };
	};
	const run = (iso: string) =>
		notifyJob(test.db, test.backupDir, { now: new Date(iso), fetchImpl });

	beforeEach(() => {
		sent.length = 0;
		savePushSubscription(
			test.db,
			{
				endpoint: 'https://push.example/device',
				p256dh:
					'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
				auth: 'BTBZMqHH6r4Tts7J_aSIgg'
			},
			'iPhone'
		);
	});

	it('warns once a day from 8 o’clock until the problem is solved', async () => {
		backupAt('2026-12-10T02:00:00Z');
		await failAt('2026-12-11T02:00:00Z', 'database or disk is full');
		await run('2026-12-11T06:45:00Z'); // 7:45 in Germany
		expect(sent).toHaveLength(0);
		await run('2026-12-11T07:00:00Z');
		await run('2026-12-11T07:15:00Z');
		expect(sent).toHaveLength(1);
		await run('2026-12-12T07:00:00Z');
		expect(sent).toHaveLength(2);
		backupJob(test.db, {
			backupDir: test.backupDir,
			retentionDays: 30,
			now: new Date('2026-12-13T02:00:00Z')
		});
		await run('2026-12-13T07:00:00Z');
		expect(sent).toHaveLength(2);
	});

	it('sends the reminder for a copy once a month', async () => {
		for (const day of ['2027-01-01', '2027-01-02', '2027-01-20', '2027-02-01', '2027-02-02']) {
			backupAt(`${day}T02:00:00Z`);
			await run(`${day}T09:00:00Z`);
		}
		expect(sent).toHaveLength(2);
	});

	it('is not repeated when the disk is too full to note it', async () => {
		backupAt('2026-12-20T02:00:00Z');
		await failAt('2026-12-21T02:00:00Z', 'database or disk is full');
		test.db.$client.exec(
			"CREATE TRIGGER full BEFORE INSERT ON notification_log BEGIN SELECT RAISE(ABORT, 'full'); END"
		);
		await run('2026-12-21T09:00:00Z');
		await run('2026-12-21T09:15:00Z');
		expect(sent).toHaveLength(1);
	});
});
