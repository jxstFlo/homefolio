import cron, { type ScheduledTask } from 'node-cron';
import type { Db } from '#lib/db/client.ts';
import { APP_TIME_ZONE } from '#lib/dates.ts';
import { hasUser } from '#lib/server/auth/users.ts';
import type { AppEnv } from '#lib/server/env.ts';
import { backupJob } from './backup-daily.ts';
import { fundsJob } from './funds-monthly.ts';
import { fxJob, pricesJob } from './prices-daily.ts';
import { recurringJob } from './recurring-run.ts';
import { notifyJob } from './notify-run.ts';
import { snapshotsJob } from './snapshots-daily.ts';
import { isOverdue, lastSuccessfulRun, runJob, type JobName } from './runner.ts';

interface JobDefinition {
	name: JobName;
	/** Cron expression in German time. */
	schedule: string;
	/** A missed run is caught up at start when the last success is older than this. */
	catchUpAfterMs: number;
	run: (db: Db, env: AppEnv) => string | void | Promise<string | void>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** All timed jobs of the app. */
export const jobDefinitions: JobDefinition[] = [
	{
		name: 'recurring:run',
		schedule: '15 0 * * *',
		catchUpAfterMs: DAY_MS,
		run: (db) => recurringJob(db)
	},
	{
		name: 'snapshots:daily',
		schedule: '45 23 * * *',
		catchUpAfterMs: DAY_MS,
		run: (db) => snapshotsJob(db)
	},
	{
		name: 'fx:daily',
		schedule: '0 17 * * 1-5',
		catchUpAfterMs: 3 * DAY_MS,
		run: (db) => fxJob(db)
	},
	{
		name: 'prices:daily',
		schedule: '30 22 * * 1-5',
		catchUpAfterMs: 3 * DAY_MS,
		run: (db) => pricesJob(db)
	},
	{
		name: 'backup:daily',
		schedule: '0 3 * * *',
		catchUpAfterMs: DAY_MS,
		run: (db, env) =>
			backupJob(db, { backupDir: env.backupDir, retentionDays: env.backupRetentionDays })
	},
	{
		// ETF holdings from the fund providers (only when switched on in the settings)
		name: 'funds:monthly',
		schedule: '20 4 2 * *',
		catchUpAfterMs: 31 * DAY_MS,
		run: (db) => fundsJob(db)
	},
	{
		// push notifications: budgets, standing orders, backups (only with registered devices)
		name: 'notify:run',
		schedule: '*/15 7-21 * * *',
		catchUpAfterMs: Number.POSITIVE_INFINITY,
		run: (db, env) => notifyJob(db, env.backupDir)
	}
];

/** Starts the timers and catches up on runs that were missed while the server was off. */
export function startJobs(getDb: () => Db, env: AppEnv): { stop: () => void } {
	const tasks: ScheduledTask[] = jobDefinitions.map((job) =>
		cron.schedule(
			job.schedule,
			// the connection is looked up on every run: restoring a backup replaces it
			() => runJob(getDb(), job.name, () => job.run(getDb(), env)),
			{
				timezone: APP_TIME_ZONE,
				name: job.name,
				noOverlap: true
			}
		)
	);

	// Nothing to catch up on before the first-run setup: there is no data yet.
	const db = getDb();
	if (hasUser(db)) {
		for (const job of jobDefinitions) {
			if (isOverdue(lastSuccessfulRun(db, job.name), job.catchUpAfterMs, new Date())) {
				void runJob(db, job.name, () => job.run(db, env));
			}
		}
	}

	return {
		stop: () => {
			for (const task of tasks) void task.stop();
		}
	};
}
