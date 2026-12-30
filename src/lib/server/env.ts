import path from 'node:path';
import { z } from 'zod';

const envSchema = z.object({
	/** Folder that contains the SQLite database file. */
	DATA_DIR: z.string().min(1).default('./data'),
	/** Folder for automatic and manual backups. */
	BACKUP_DIR: z.string().min(1).default('./backups'),
	/** Days to keep backups. */
	BACKUP_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
	/** Folder with the Drizzle SQL migrations (set in the Docker image). */
	MIGRATIONS_DIR: z.string().min(1).default('./src/lib/db/migrations'),
	/** Set to "false" to disable timed jobs (used by tests). */
	JOBS_ENABLED: z
		.enum(['true', 'false'])
		.default('true')
		.transform((value) => value === 'true'),
	/** Version label shown in the settings (git commit of the image). */
	APP_VERSION: z.string().default('dev')
});

export type AppEnv = {
	dataDir: string;
	databaseFile: string;
	backupDir: string;
	backupRetentionDays: number;
	migrationsDir: string;
	jobsEnabled: boolean;
	appVersion: string;
};

let cached: AppEnv | undefined;

export function readEnv(source: Record<string, string | undefined> = process.env): AppEnv {
	const parsed = envSchema.parse(source);
	const dataDir = path.resolve(parsed.DATA_DIR);
	return {
		dataDir,
		databaseFile: path.join(dataDir, 'finanzen.db'),
		backupDir: path.resolve(parsed.BACKUP_DIR),
		backupRetentionDays: parsed.BACKUP_RETENTION_DAYS,
		migrationsDir: path.resolve(parsed.MIGRATIONS_DIR),
		jobsEnabled: parsed.JOBS_ENABLED,
		appVersion: parsed.APP_VERSION || 'dev'
	};
}

export function getEnv(): AppEnv {
	cached ??= readEnv();
	return cached;
}
