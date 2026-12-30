import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type Db } from '../../src/lib/db/client.ts';
import { runMigrations } from '../../src/lib/db/migrate.ts';

export const MIGRATIONS_DIR = path.resolve('src/lib/db/migrations');

export interface TestDb {
	db: Db;
	/** Temporary folder that contains the database file. */
	dir: string;
	backupDir: string;
	cleanup: () => void;
}

/** A fresh, fully migrated database in a temporary folder. Call `cleanup()` after the test. */
export function createTestDb(): TestDb {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finanzen-test-'));
	const backupDir = path.join(dir, 'backups');
	const db = openDatabase(path.join(dir, 'finanzen.db'));
	runMigrations(db, { migrationsDir: MIGRATIONS_DIR, backupDir });
	return {
		db,
		dir,
		backupDir,
		cleanup: () => {
			db.$client.close();
			fs.rmSync(dir, { recursive: true, force: true });
		}
	};
}
