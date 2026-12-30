import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	copyInMemory,
	createBackup,
	listBackups,
	protectBackups,
	pruneBackups
} from '../../../src/lib/db/backup.ts';
import { openDatabase } from '../../../src/lib/db/client.ts';
import { runMigrations } from '../../../src/lib/db/migrate.ts';
import { getSetting, setSetting } from '../../../src/lib/server/settings.ts';
import { createUser, verifyLogin } from '../../../src/lib/server/auth/users.ts';
import { verifyBackupFile } from '../../../src/lib/server/restore.ts';
import { createTestDb, MIGRATIONS_DIR, type TestDb } from '../../fixtures/db.ts';

const DAY = 24 * 60 * 60 * 1000;

let test: TestDb;
beforeEach(() => {
	test = createTestDb();
});
afterEach(() => test.cleanup());

/** Copies the real migrations and adds one more, as a future update would. */
function migrationsWithUpdate(): string {
	const dir = path.join(test.dir, 'migrations-next');
	fs.cpSync(MIGRATIONS_DIR, dir, { recursive: true });
	const journalFile = path.join(dir, 'meta', '_journal.json');
	const journal = JSON.parse(fs.readFileSync(journalFile, 'utf8'));
	const last = journal.entries[journal.entries.length - 1];
	journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1000, tag: '9999_test' });
	fs.writeFileSync(journalFile, JSON.stringify(journal));
	fs.writeFileSync(path.join(dir, '9999_test.sql'), 'CREATE TABLE `test_update` (`id` text);');
	return dir;
}

describe('database', () => {
	it('runs in WAL mode with foreign keys enabled', () => {
		expect(test.db.$client.pragma('journal_mode', { simple: true })).toBe('wal');
		expect(test.db.$client.pragma('foreign_keys', { simple: true })).toBe(1);
	});

	it('creates all tables on first start', () => {
		const tables = test.db.$client
			.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
			.all()
			.map((row) => (row as { name: string }).name);
		expect(tables).toEqual(expect.arrayContaining(['job_runs', 'sessions', 'settings', 'users']));
	});
});

describe('runMigrations', () => {
	it('does nothing when the database is up to date', () => {
		const result = runMigrations(test.db, {
			migrationsDir: MIGRATIONS_DIR,
			backupDir: test.backupDir
		});
		expect(result).toEqual({ applied: 0, backup: null });
		expect(listBackups(test.backupDir)).toHaveLength(0);
	});

	it('does not back up an empty, brand-new database', () => {
		const db = openDatabase(path.join(test.dir, 'new.db'));
		const result = runMigrations(db, { migrationsDir: MIGRATIONS_DIR, backupDir: test.backupDir });
		db.$client.close();
		expect(result.applied).toBeGreaterThan(0);
		expect(result.backup).toBeNull();
	});

	it('backs up the existing data before applying an update', async () => {
		await createUser(test.db, 'geheim-123');
		const result = runMigrations(test.db, {
			migrationsDir: migrationsWithUpdate(),
			backupDir: test.backupDir,
			now: new Date(2026, 10, 14, 9, 30, 5)
		});

		expect(result.applied).toBe(1);
		expect(result.backup?.name).toBe('finanzen-vor-update-2026-11-14_09-30-05.db');

		// the update was applied to the live database …
		expect(test.db.$client.prepare('SELECT count(*) AS n FROM test_update').get()).toEqual({
			n: 0
		});

		// … and the backup holds the state from before, including the data
		const backup = openDatabase(result.backup!.path);
		expect(await verifyLogin(backup, 'geheim-123')).not.toBeNull();
		expect(() => backup.$client.prepare('SELECT 1 FROM test_update').get()).toThrow();
		backup.$client.close();
	});
});

describe('backups', () => {
	it('writes a complete copy of the database', async () => {
		await createUser(test.db, 'geheim-123');
		setSetting(test.db, 'theme', 'dark');
		const backup = createBackup(
			test.db.$client,
			test.backupDir,
			'auto',
			new Date(2026, 10, 14, 3, 0, 0)
		);

		expect(backup.name).toBe('finanzen-auto-2026-11-14_03-00-00.db');
		expect(backup.sizeBytes).toBeGreaterThan(0);

		const copy = openDatabase(backup.path);
		expect(getSetting(copy, 'theme')).toBe('dark');
		expect(await verifyLogin(copy, 'geheim-123')).not.toBeNull();
		copy.$client.close();
	});

	it('can only be read by the app itself', () => {
		const backup = createBackup(test.db.$client, test.backupDir, 'manuell');
		expect(fs.statSync(backup.path).mode & 0o777).toBe(0o600);
		expect(fs.statSync(path.join(test.dir, 'finanzen.db')).mode & 0o777).toBe(0o600);
	});

	it('takes the read permission of others away from older backups', () => {
		const { path: old } = createBackup(test.db.$client, test.backupDir, 'auto');
		const other = path.join(test.backupDir, 'notizen.txt');
		fs.writeFileSync(other, 'x');
		for (const file of [old, other]) fs.chmodSync(file, 0o644);
		protectBackups(test.backupDir);
		expect(fs.statSync(old).mode & 0o777).toBe(0o600);
		expect(fs.statSync(other).mode & 0o777).toBe(0o644);
	});

	it('protects an existing database, including its side files', () => {
		const file = path.join(test.dir, 'alt.db');
		const first = openDatabase(file);
		first.$client.exec('CREATE TABLE t (x)');
		for (const suffix of ['', '-wal', '-shm']) fs.chmodSync(file + suffix, 0o644);
		const second = openDatabase(file);
		for (const suffix of ['', '-wal', '-shm'])
			expect(fs.statSync(file + suffix).mode & 0o777).toBe(0o600);
		second.$client.close();
		first.$client.close();
	});

	it('lists only its own files, newest first', () => {
		const old = createBackup(
			test.db.$client,
			test.backupDir,
			'auto',
			new Date(2026, 10, 1, 3, 0, 0)
		);
		fs.utimesSync(old.path, new Date(2026, 10, 1), new Date(2026, 10, 1));
		createBackup(test.db.$client, test.backupDir, 'manuell', new Date(2026, 10, 2, 8, 0, 0));
		fs.writeFileSync(path.join(test.backupDir, 'urlaub.jpg'), 'x');

		expect(listBackups(test.backupDir).map((backup) => backup.name)).toEqual([
			'finanzen-manuell-2026-11-02_08-00-00.db',
			'finanzen-auto-2026-11-01_03-00-00.db'
		]);
		expect(listBackups(path.join(test.dir, 'missing'))).toEqual([]);
	});

	it('leaves nothing behind that looks like a backup when writing fails', () => {
		createBackup(test.db.$client, test.backupDir, 'auto', new Date(2026, 10, 1, 3, 0, 0));
		// left over from a run that was cut off
		const leftover = path.join(test.backupDir, 'finanzen-auto-2026-11-02_03-00-00.db.unfertig');
		fs.writeFileSync(leftover, 'halb');
		const broken = {
			prepare: () => ({
				run: (target: string) => {
					fs.writeFileSync(target, 'halb geschrieben');
				}
			})
		} as unknown as typeof test.db.$client;
		expect(() =>
			createBackup(broken, test.backupDir, 'auto', new Date(2026, 10, 3, 3, 0, 0))
		).toThrow();
		expect(fs.readdirSync(test.backupDir)).toEqual(['finanzen-auto-2026-11-01_03-00-00.db']);
	});

	it('offers a complete copy from memory when no file can be written', async () => {
		await createUser(test.db, 'geheim-123');
		const file = path.join(test.dir, 'kopie.db');
		fs.writeFileSync(file, copyInMemory(test.db.$client));
		verifyBackupFile(file);
		const copy = openDatabase(file);
		expect(await verifyLogin(copy, 'geheim-123')).not.toBeNull();
		copy.$client.close();
	});

	it('deletes backups older than 30 days', () => {
		const now = new Date(2026, 10, 14, 3, 0, 0);
		const ages = [0, 29, 31, 45];
		for (const age of ages) {
			const date = new Date(now.getTime() - age * DAY);
			const backup = createBackup(test.db.$client, test.backupDir, 'auto', date);
			fs.utimesSync(backup.path, date, date);
		}

		const deleted = pruneBackups(test.backupDir, 30, now);

		expect(deleted).toHaveLength(2);
		expect(listBackups(test.backupDir).map((backup) => backup.name)).toEqual([
			'finanzen-auto-2026-11-14_03-00-00.db',
			'finanzen-auto-2026-10-16_03-00-00.db'
		]);
	});

	it('goes by the date in the name, not by the date of the file (copied folder)', () => {
		const now = new Date(2026, 10, 14, 3, 0, 0);
		for (const age of [0, 1, 45]) {
			const date = new Date(now.getTime() - age * DAY);
			const backup = createBackup(test.db.$client, test.backupDir, 'auto', date);
			// copying a folder gives all files a new date, here the oldest one the newest
			const copied = new Date(now.getTime() + age * 1000);
			fs.utimesSync(backup.path, copied, copied);
		}
		const [latest] = listBackups(test.backupDir);
		expect(latest.name).toBe('finanzen-auto-2026-11-14_03-00-00.db');
		expect(latest.createdAt).toEqual(now);
		expect(pruneBackups(test.backupDir, 30, now)).toEqual(['finanzen-auto-2026-09-30_03-00-00.db']);
	});

	it('always keeps the newest backup, however old it is', () => {
		const old = new Date(2026, 0, 1, 3, 0, 0);
		const backup = createBackup(test.db.$client, test.backupDir, 'auto', old);
		fs.utimesSync(backup.path, old, old);
		expect(pruneBackups(test.backupDir, 30, new Date(2026, 10, 14))).toEqual([]);
		expect(listBackups(test.backupDir)).toHaveLength(1);
	});
});

describe('settings', () => {
	it('returns the default until a value is saved', () => {
		expect(getSetting(test.db, 'theme')).toBe('auto');
		setSetting(test.db, 'theme', 'dark');
		expect(getSetting(test.db, 'theme')).toBe('dark');
		setSetting(test.db, 'theme', 'light');
		expect(getSetting(test.db, 'theme')).toBe('light');
	});

	it('falls back to the default for broken values', () => {
		test.db.$client.prepare("INSERT INTO settings (key, value) VALUES ('theme', 'kaputt')").run();
		expect(getSetting(test.db, 'theme')).toBe('auto');
		expect(() => setSetting(test.db, 'theme', 'pink' as never)).toThrow();
	});

	it('stores the app icon, only one of the known ones', () => {
		expect(getSetting(test.db, 'app_icon')).toBe('glas');
		setSetting(test.db, 'app_icon', 'euro');
		expect(getSetting(test.db, 'app_icon')).toBe('euro');
		expect(() => setSetting(test.db, 'app_icon', '../x' as never)).toThrow();
	});

	it('stores the accent colour, only as #rrggbb', () => {
		expect(getSetting(test.db, 'accent_color')).toBeNull();
		setSetting(test.db, 'accent_color', '#9333ea');
		expect(getSetting(test.db, 'accent_color')).toBe('#9333ea');
		expect(() => setSetting(test.db, 'accent_color', 'red;background:url(x)')).toThrow();
		setSetting(test.db, 'accent_color', null);
		expect(getSetting(test.db, 'accent_color')).toBeNull();
	});
});
