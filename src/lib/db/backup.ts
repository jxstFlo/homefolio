import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { Sqlite } from './client.ts';
import { makePrivate } from './private-file.ts';
import { t } from '#lib/i18n/backup/index.ts';

export type BackupKind = 'auto' | 'manuell' | 'vor-update' | 'vor-wiederherstellung';

const BACKUP_FILE =
	/^finanzen-(?:auto|manuell|vor-update|vor-wiederherstellung)-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})\.db$/;

/** A backup that is still being written. Never listed, and removed by the next backup. */
const UNFINISHED_FILE = /^finanzen-.*\.db\.unfertig$/;

export interface BackupFile {
	name: string;
	path: string;
	sizeBytes: number;
	/** From the file name: the date of the file changes when the folder is copied. */
	createdAt: Date;
}

function timestamp(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return (
		`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
		`_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`
	);
}

/** Reads the whole copy once: a backup only counts when it can be restored. */
function assertIntact(file: string): void {
	const copy = new Database(file, { readonly: true, fileMustExist: true });
	try {
		const result = copy.pragma('integrity_check', { simple: true });
		if (result !== 'ok') throw new Error(t.fileDamaged(String(result)));
	} finally {
		copy.close();
	}
}

/**
 * Writes a consistent copy of the database into `backupDir` (SQLite `VACUUM INTO`).
 * The result is a single, complete database file without WAL side files. It gets its final name
 * only after it was checked, so a half-written file (disk full) never looks like a backup.
 */
export function createBackup(
	sqlite: Sqlite,
	backupDir: string,
	kind: BackupKind,
	now: Date = new Date()
): BackupFile {
	fs.mkdirSync(backupDir, { recursive: true });
	const name = backupFileName(kind, now);
	const target = path.join(backupDir, name);
	for (const entry of fs.readdirSync(backupDir)) {
		if (UNFINISHED_FILE.test(entry)) fs.rmSync(path.join(backupDir, entry), { force: true });
	}
	const unfinished = `${target}.unfertig`;
	try {
		// created empty first, so that nobody else can read it at any moment
		fs.closeSync(fs.openSync(unfinished, 'w', 0o600));
		sqlite.prepare('VACUUM INTO ?').run(unfinished);
		assertIntact(unfinished);
		fs.renameSync(unfinished, target);
	} catch (error) {
		fs.rmSync(unfinished, { force: true });
		throw error;
	}
	return {
		name,
		path: target,
		sizeBytes: fs.statSync(target).size,
		createdAt: backupDate(name)!
	};
}

/**
 * A complete copy of the database in memory – for the download when no backup can be written
 * (disk full). Switched from WAL to the normal journal, so the single file is complete.
 */
export function copyInMemory(sqlite: Sqlite): Buffer {
	const bytes = sqlite.serialize();
	// file format version for writing and reading: 1 = rollback journal, 2 = WAL (SQLite file header)
	bytes[18] = 1;
	bytes[19] = 1;
	return bytes;
}

/** Name of a backup file; the date is the local time of the server. */
export function backupFileName(kind: BackupKind, now: Date = new Date()): string {
	return `finanzen-${kind}-${timestamp(now)}.db`;
}

/** The moment a backup was made, in whole seconds. Null when the name is not from the app. */
function backupDate(name: string): Date | null {
	const parts = BACKUP_FILE.exec(name)?.slice(1).map(Number);
	if (!parts) return null;
	const [year, month, day, hour, minute, second] = parts;
	return new Date(year, month - 1, day, hour, minute, second);
}

/** Lists backup files, newest first. Files that were not created by the app are ignored. */
export function listBackups(backupDir: string): BackupFile[] {
	if (!fs.existsSync(backupDir)) return [];
	return fs
		.readdirSync(backupDir)
		.flatMap((name) => {
			const createdAt = backupDate(name);
			if (!createdAt) return [];
			const file = path.join(backupDir, name);
			return [{ name, path: file, sizeBytes: fs.statSync(file).size, createdAt }];
		})
		.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.name < b.name ? 1 : -1));
}

/** Backups from before 24.12.2026 could be read by every user of the server. */
export function protectBackups(backupDir: string): void {
	for (const backup of listBackups(backupDir)) makePrivate(backup.path);
}

/**
 * Deletes backups older than `retentionDays`. The newest backup is always kept,
 * even if it is older (e.g. the server was switched off for a long time).
 */
export function pruneBackups(
	backupDir: string,
	retentionDays: number,
	now: Date = new Date()
): string[] {
	const cutoff = now.getTime() - retentionDays * 24 * 60 * 60 * 1000;
	const deleted: string[] = [];
	for (const backup of listBackups(backupDir).slice(1)) {
		if (backup.createdAt.getTime() < cutoff) {
			fs.rmSync(backup.path, { force: true });
			deleted.push(backup.name);
		}
	}
	return deleted;
}
