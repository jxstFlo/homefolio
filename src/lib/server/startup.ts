import { protectBackups } from '#lib/db/backup.ts';
import { runMigrations } from '#lib/db/migrate.ts';
import { startJobs } from '../../jobs/scheduler.ts';
import { deleteExpiredSessions } from './auth/sessions.ts';
import { getDb } from './db.ts';
import { markDefaultCategories, seedDefaultCategories } from './services/categories.ts';
import { getEnv } from './env.ts';

const globalStore = globalThis as typeof globalThis & { __finanzenStarted?: boolean };

/**
 * Runs once when the server starts: backup + migrations, housekeeping, timed jobs.
 * This is what makes `docker compose up -d` enough – no manual steps.
 */
export function startup(): void {
	if (globalStore.__finanzenStarted) return;
	globalStore.__finanzenStarted = true;

	const env = getEnv();
	const db = getDb();

	protectBackups(env.backupDir);
	const migration = runMigrations(db, {
		migrationsDir: env.migrationsDir,
		backupDir: env.backupDir
	});
	if (migration.backup) console.log(`[startup] backup before update: ${migration.backup.name}`);
	if (migration.applied > 0) console.log(`[startup] applied ${migration.applied} migration(s)`);

	deleteExpiredSessions(db);
	markDefaultCategories(db);
	const seeded = seedDefaultCategories(db);
	if (seeded > 0) console.log(`[startup] created ${seeded} default categories`);

	if (env.jobsEnabled) {
		const jobs = startJobs(getDb, env);
		process.once('sveltekit:shutdown', () => {
			jobs.stop();
			getDb().$client.close();
		});
	}
	console.log(`[startup] Homefolio ${env.appVersion} ready, database: ${env.databaseFile}`);
}
