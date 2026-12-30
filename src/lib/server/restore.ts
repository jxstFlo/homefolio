import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createBackup } from '#lib/db/backup.ts';
import { openDatabase, type Sqlite } from '#lib/db/client.ts';
import { runMigrations } from '#lib/db/migrate.ts';
import { markDefaultCategories } from './services/categories.ts';
import { getDb, replaceDatabase } from './db.ts';
import { getEnv, type AppEnv } from './env.ts';
import { markSnapshotsDirty } from './services/dirty.ts';
import { t } from '#lib/i18n/backup/index.ts';

export class RestoreError extends Error {}

const REQUIRED_TABLES = ['users', 'settings', '__drizzle_migrations'];

/** Checks that a file is an intact database of this app. Throws a RestoreError otherwise. */
export function verifyBackupFile(file: string): void {
	let candidate: Database.Database;
	try {
		candidate = new Database(file, { readonly: true, fileMustExist: true });
	} catch {
		throw new RestoreError(t.notABackup);
	}
	try {
		const check = candidate.pragma('integrity_check', { simple: true });
		if (check !== 'ok') throw new RestoreError(t.damaged);
		const tables = (
			candidate.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
				name: string;
			}[]
		).map((row) => row.name);
		if (!REQUIRED_TABLES.every((name) => tables.includes(name))) {
			throw new RestoreError(t.notABackup);
		}
		const users = candidate.prepare('SELECT count(*) AS count FROM users').get() as {
			count: number;
		};
		if (users.count === 0) throw new RestoreError(t.noUser);
	} catch (error) {
		if (error instanceof RestoreError) throw error;
		throw new RestoreError(t.notABackup);
	} finally {
		candidate.close();
	}
}

/** Logins that can be removed in the settings: table and the column that identifies them. */
const REVOCABLE = [
	['passkeys', 'credential_id'],
	['api_tokens', 'token_hash'],
	['push_subscriptions', 'endpoint']
] as const;

/**
 * An old backup must not let anyone in again who was signed out since: no device stays signed
 * in, and passkeys, access keys and notification devices that have been removed stay removed.
 * On a new server (another user) there is nothing to compare with – the backup's logins count.
 */
function dropRevokedLogins(restored: Sqlite, current: Sqlite): void {
	const userId = (db: Sqlite) => db.prepare('SELECT id FROM users LIMIT 1').pluck().get();
	restored.transaction(() => {
		restored.exec('DELETE FROM sessions; DELETE FROM webauthn_challenges;');
		if (userId(restored) !== userId(current)) return;
		for (const [table, column] of REVOCABLE) {
			const valid = new Set(current.prepare(`SELECT ${column} FROM ${table}`).pluck().all());
			const remove = restored.prepare(`DELETE FROM ${table} WHERE ${column} = ?`);
			for (const key of restored.prepare(`SELECT ${column} FROM ${table}`).pluck().all()) {
				if (!valid.has(key)) remove.run(key);
			}
		}
	})();
}

/** Brings the uploaded file up to date while the current database is still in use. */
function prepareBackupFile(file: string, current: Sqlite, env: AppEnv): void {
	const restored = openDatabase(file);
	try {
		runMigrations(restored, { migrationsDir: env.migrationsDir, backupDir: env.backupDir });
		markDefaultCategories(restored);
		dropRevokedLogins(restored.$client, current);
	} catch (error) {
		console.error('[restore] the backup could not be brought up to date:', error);
		throw new RestoreError(t.wrongVersion);
	} finally {
		// closing also writes everything into the one file (no WAL side files are left)
		restored.$client.close();
	}
}

/**
 * Replaces all data with the uploaded backup. A backup from an older version is brought up to
 * date first; only when that worked, the current state is saved ("vor-wiederherstellung") and
 * the files are swapped.
 */
export function restoreBackup(bytes: Uint8Array): { safetyBackup: string } {
	const env = getEnv();
	const temp = path.join(env.dataDir, `restore-${Date.now()}.db`);
	try {
		fs.writeFileSync(temp, bytes, { mode: 0o600 });
		verifyBackupFile(temp);
		const current = getDb().$client;
		prepareBackupFile(temp, current, env);
		const safety = createBackup(current, env.backupDir, 'vor-wiederherstellung');
		replaceDatabase(temp);
		markSnapshotsDirty();
		return { safetyBackup: safety.name };
	} finally {
		// after a successful swap there is nothing left to remove
		for (const suffix of ['', '-wal', '-shm']) fs.rmSync(temp + suffix, { force: true });
	}
}
