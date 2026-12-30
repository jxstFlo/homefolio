import fs from 'node:fs';
import { openDatabase, type Db } from '#lib/db/client.ts';
import { getEnv } from './env.ts';

// Survives hot module reloads in development, so the file is opened only once.
const globalStore = globalThis as typeof globalThis & { __finanzenDb?: Db };

/** The one database connection of the running app. */
export function getDb(): Db {
	globalStore.__finanzenDb ??= openDatabase(getEnv().databaseFile);
	return globalStore.__finanzenDb;
}

/**
 * Swaps the database file for another one (restoring a backup): closes the connection,
 * replaces the file and opens it again. The caller has verified the new file.
 */
export function replaceDatabase(newFile: string): Db {
	const target = getEnv().databaseFile;
	globalStore.__finanzenDb?.$client.close();
	globalStore.__finanzenDb = undefined;
	for (const suffix of ['-wal', '-shm']) fs.rmSync(target + suffix, { force: true });
	fs.renameSync(newFile, target);
	return getDb();
}
