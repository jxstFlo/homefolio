import fs from 'node:fs';
import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { createBackup, type BackupFile } from './backup.ts';
import type { Db } from './client.ts';

export interface MigrationResult {
	applied: number;
	backup: BackupFile | null;
}

function countMigrationFiles(migrationsDir: string): number {
	const journalFile = path.join(migrationsDir, 'meta', '_journal.json');
	const journal = JSON.parse(fs.readFileSync(journalFile, 'utf8')) as { entries: unknown[] };
	return journal.entries.length;
}

function countAppliedMigrations(db: Db): number {
	const table = db.$client
		.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
		.get();
	if (!table) return 0;
	const row = db.$client.prepare('SELECT count(*) AS count FROM __drizzle_migrations').get() as {
		count: number;
	};
	return row.count;
}

/**
 * Brings the database schema up to date. If an existing database is about to be changed,
 * a backup is written first so that an update can always be undone.
 */
export function runMigrations(
	db: Db,
	options: { migrationsDir: string; backupDir: string; now?: Date }
): MigrationResult {
	const available = countMigrationFiles(options.migrationsDir);
	const applied = countAppliedMigrations(db);
	const pending = available - applied;

	let backup: BackupFile | null = null;
	if (pending > 0 && applied > 0) {
		backup = createBackup(db.$client, options.backupDir, 'vor-update', options.now);
	}
	if (pending > 0) {
		migrate(db, { migrationsFolder: options.migrationsDir });
	}
	return { applied: Math.max(pending, 0), backup };
}
