import { and, desc, eq } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { jobRuns } from '#lib/db/schema.ts';
import { uuidv7 } from '#lib/ids.ts';
import { inLanguage } from '#lib/server/language.ts';
import { getSetting } from '#lib/server/settings.ts';

export type JobName =
	| 'backup:daily'
	| 'recurring:run'
	| 'snapshots:daily'
	| 'prices:daily'
	| 'fx:daily'
	| 'notify:run'
	| 'funds:monthly';

export interface JobRun {
	job: string;
	startedAt: string;
	finishedAt: string | null;
	status: 'running' | 'ok' | 'error';
	message: string | null;
}

/**
 * Results that could not be written to `job_runs` (disk full). Kept in memory, so that exactly
 * this case – the most likely reason for a failed backup – does not go unnoticed.
 */
const unrecorded = new WeakMap<Db, Map<string, JobRun>>();

function rememberUnrecorded(db: Db, run: JobRun, error: unknown): void {
	console.error(`[jobs] ${run.job}: result could not be stored:`, error);
	const runs = unrecorded.get(db) ?? new Map<string, JobRun>();
	runs.set(run.job, run);
	unrecorded.set(db, runs);
}

/**
 * Runs a job and records start, end and result in `job_runs`.
 * Errors are stored (and shown in the settings) instead of crashing the app. The job also runs
 * when nothing can be recorded.
 */
export async function runJob(
	db: Db,
	job: JobName,
	task: () => string | void | Promise<string | void>,
	now: () => Date = () => new Date()
): Promise<JobRun> {
	const id = uuidv7(now().getTime());
	const startedAt = now().toISOString();
	let recordError: unknown;
	try {
		db.insert(jobRuns).values({ id, job, startedAt, status: 'running' }).run();
	} catch (error) {
		recordError = error;
	}

	let status: 'ok' | 'error' = 'ok';
	let message: string | null;
	try {
		message = (await inLanguage(getSetting(db, 'language'), task)) ?? null;
	} catch (error) {
		status = 'error';
		message = error instanceof Error ? error.message : String(error);
		console.error(`[jobs] ${job} failed:`, error);
	}
	const finishedAt = now().toISOString();
	const run: JobRun = { job, startedAt, finishedAt, status, message };
	if (!recordError) {
		try {
			db.update(jobRuns).set({ finishedAt, status, message }).where(eq(jobRuns.id, id)).run();
		} catch (error) {
			recordError = error;
		}
	}
	if (recordError) rememberUnrecorded(db, run, recordError);
	return run;
}

export function lastRun(db: Db, job: JobName): JobRun | null {
	const stored: JobRun | null =
		db.select().from(jobRuns).where(eq(jobRuns.job, job)).orderBy(desc(jobRuns.startedAt)).get() ??
		null;
	const inMemory = unrecorded.get(db)?.get(job);
	if (inMemory && (!stored || inMemory.startedAt >= stored.startedAt)) return inMemory;
	return stored;
}

export function lastSuccessfulRun(db: Db, job: JobName): JobRun | null {
	return (
		db
			.select()
			.from(jobRuns)
			.where(and(eq(jobRuns.job, job), eq(jobRuns.status, 'ok')))
			.orderBy(desc(jobRuns.startedAt))
			.get() ?? null
	);
}

/** True when a job has never succeeded or its last success is older than `maxAgeMs`. */
export function isOverdue(lastSuccess: JobRun | null, maxAgeMs: number, now: Date): boolean {
	if (!lastSuccess) return true;
	return now.getTime() - new Date(lastSuccess.startedAt).getTime() >= maxAgeMs;
}
