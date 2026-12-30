import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backupJob } from '../../../src/jobs/backup-daily.ts';
import {
	isOverdue,
	lastRun,
	lastSuccessfulRun,
	runJob,
	type JobRun
} from '../../../src/jobs/runner.ts';
import { jobDefinitions } from '../../../src/jobs/scheduler.ts';
import { listBackups } from '../../../src/lib/db/backup.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';
import cron from 'node-cron';

const HOUR = 60 * 60 * 1000;

let test: TestDb;
beforeEach(() => {
	test = createTestDb();
});
afterEach(() => test.cleanup());

function clock(...times: string[]) {
	const queue = times.map((time) => new Date(time));
	return () => queue.shift() ?? new Date(times[times.length - 1]);
}

describe('runJob', () => {
	it('records a successful run', async () => {
		const run = await runJob(
			test.db,
			'backup:daily',
			() => 'fertig',
			clock('2026-11-14T02:00:00Z', '2026-11-14T02:00:00Z', '2026-11-14T02:00:03Z')
		);
		expect(run).toMatchObject({ status: 'ok', message: 'fertig' });
		expect(lastRun(test.db, 'backup:daily')).toMatchObject({
			job: 'backup:daily',
			status: 'ok',
			startedAt: '2026-11-14T02:00:00.000Z',
			finishedAt: '2026-11-14T02:00:03.000Z',
			message: 'fertig'
		});
	});

	it('records errors instead of throwing', async () => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		const run = await runJob(test.db, 'backup:daily', () => {
			throw new Error('Platte voll');
		});
		consoleError.mockRestore();
		expect(run).toMatchObject({ status: 'error', message: 'Platte voll' });
		expect(lastRun(test.db, 'backup:daily')?.status).toBe('error');
		expect(lastSuccessfulRun(test.db, 'backup:daily')).toBeNull();
	});

	it('finds the last successful run even if a later one failed', async () => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		await runJob(test.db, 'backup:daily', () => 'ok', clock('2026-11-13T02:00:00Z'));
		await runJob(
			test.db,
			'backup:daily',
			() => Promise.reject(new Error('kaputt')),
			clock('2026-11-14T02:00:00Z')
		);
		consoleError.mockRestore();
		expect(lastRun(test.db, 'backup:daily')?.status).toBe('error');
		expect(lastSuccessfulRun(test.db, 'backup:daily')?.startedAt).toBe('2026-11-13T02:00:00.000Z');
	});
});

describe('isOverdue (catching up after the server was off)', () => {
	const run = (startedAt: string): JobRun => ({
		job: 'backup:daily',
		startedAt,
		finishedAt: startedAt,
		status: 'ok',
		message: null
	});
	const now = new Date('2026-11-14T08:00:00Z');

	it('is overdue when the job never ran', () => {
		expect(isOverdue(null, 24 * HOUR, now)).toBe(true);
	});

	it('is not overdue 6 hours after the last run', () => {
		expect(isOverdue(run('2026-11-14T02:00:00Z'), 24 * HOUR, now)).toBe(false);
	});

	it('is overdue 30 hours after the last run', () => {
		expect(isOverdue(run('2026-11-13T02:00:00Z'), 24 * HOUR, now)).toBe(true);
	});
});

describe('backupJob', () => {
	it('creates a backup and reports the file name', () => {
		const message = backupJob(test.db, {
			backupDir: test.backupDir,
			retentionDays: 30,
			now: new Date(2026, 10, 14, 3, 0, 0)
		});
		expect(message).toBe('finanzen-auto-2026-11-14_03-00-00.db erstellt');
		expect(listBackups(test.backupDir)).toHaveLength(1);
	});
});

describe('job schedule', () => {
	it('runs the backup every night at 03:00 with valid cron expressions', () => {
		const backup = jobDefinitions.find((job) => job.name === 'backup:daily');
		expect(backup?.schedule).toBe('0 3 * * *');
		for (const job of jobDefinitions) expect(cron.validate(job.schedule)).toBe(true);
	});
});
