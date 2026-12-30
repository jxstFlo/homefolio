import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../../../src/lib/db/client.ts';
import { runMigrations } from '../../../src/lib/db/migrate.ts';
import { isUuid } from '../../../src/lib/ids.ts';
import { MIGRATIONS_DIR } from '../../fixtures/db.ts';

/**
 * Until December 2026 an account had one interest rate (accounts.interest_rate_bp). Migration
 * 0010 moves it to the list interest_rates. This test builds a database in the old state with
 * invented data and checks that the rate arrives and that nothing else changes.
 */

let dir: string;
let db: Db;
const NOW = '2026-11-01T10:00:00.000Z';

function migrationsUpTo(last: number): string {
	const target = path.join(dir, 'migrations');
	fs.cpSync(MIGRATIONS_DIR, target, { recursive: true });
	const journalFile = path.join(target, 'meta', '_journal.json');
	const journal = JSON.parse(fs.readFileSync(journalFile, 'utf8')) as {
		entries: { idx: number }[];
	};
	journal.entries = journal.entries.filter((entry) => entry.idx <= last);
	fs.writeFileSync(journalFile, JSON.stringify(journal));
	return target;
}

const migrate = () =>
	runMigrations(db, { migrationsDir: MIGRATIONS_DIR, backupDir: path.join(dir, 'backups') });

beforeEach(() => {
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finanzen-migration-'));
	db = openDatabase(path.join(dir, 'finanzen.db'));
	runMigrations(db, { migrationsDir: migrationsUpTo(9), backupDir: path.join(dir, 'backups') });
});

afterEach(() => {
	db.$client.close();
	fs.rmSync(dir, { recursive: true, force: true });
});

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;

function account(
	n: number,
	type: string,
	opening: string,
	rate: number | null,
	from: string | null
) {
	db.$client
		.prepare(
			`INSERT INTO accounts (id, name, type, opening_balance_cents, opening_date,
			   interest_rate_bp, interest_from) VALUES (?, ?, ?, 1000000, ?, ?, ?)`
		)
		.run(id(n), `Konto ${n}`, type, opening, rate, from);
}

function payout(n: number, accountId: string, date: string, extra: { recurringId?: string } = {}) {
	if (extra.recurringId)
		db.$client
			.prepare(
				`INSERT INTO recurring (id, name, account_id, type, amount_cents, interval, start_date, next_due_date)
				 VALUES (?, 'Bonus', ?, 'income', 100, 'monthly', '2026-01-01', '2027-01-01')`
			)
			.run(extra.recurringId, accountId);
	db.$client
		.prepare(
			`INSERT INTO transactions (id, account_id, date, amount_cents, type, payee, recurring_id,
			   source, created_at, updated_at) VALUES (?, ?, ?, 1500, 'income', 'Zinsen', ?, 'recurring', ?, ?)`
		)
		.run(id(n), accountId, date, extra.recurringId ?? null, NOW, NOW);
}

describe('migration 0010 (interest rates with a start date)', () => {
	it('moves the rate of every account and keeps everything else', () => {
		// rate entered on 16 December, nothing paid yet
		account(1, 'savings', '2026-01-01', 250, '2026-12-16');
		// pays since the summer: first payout on 1 August covers July
		account(2, 'savings', '2026-01-01', 200, '2026-12-01');
		payout(21, id(2), '2026-08-01');
		payout(22, id(2), '2026-12-01');
		// opened in the middle of the month of its first payout
		account(3, 'savings', '2026-07-20', 175, '2026-12-01');
		payout(31, id(3), '2026-08-01');
		// Festgeld: first yearly payout covers the year before
		account(4, 'fixed_deposit', '2024-03-15', 300, '2026-03-15');
		payout(41, id(4), '2026-03-15');
		// a standing order called "Zinsen" is no payout of the app
		account(5, 'savings', '2026-01-01', 100, '2026-12-10');
		payout(51, id(5), '2026-05-01', { recurringId: id(52) });
		// no interest
		account(6, 'checking', '2026-01-01', null, null);
		const before = {
			accounts: db.$client
				.prepare(
					'SELECT id, name, type, opening_balance_cents, opening_date, interest_from FROM accounts'
				)
				.all(),
			transactions: db.$client.prepare('SELECT * FROM transactions').all()
		};

		const result = migrate();
		expect(result.backup).not.toBeNull();

		const rows = db.$client
			.prepare('SELECT * FROM interest_rates ORDER BY account_id')
			.all() as Record<string, unknown>[];
		expect(rows.map((r) => [r.account_id, r.valid_from, r.valid_until, r.rate_bp])).toEqual([
			[id(1), '2026-12-16', null, 250],
			[id(2), '2026-07-01', null, 200],
			[id(3), '2026-07-20', null, 175],
			[id(4), '2025-03-15', null, 300],
			[id(5), '2026-12-10', null, 100]
		]);
		for (const row of rows) {
			expect(isUuid(row.id)).toBe(true);
			expect(String(row.id)[14]).toBe('7');
			expect(row.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
		}
		expect(new Set(rows.map((r) => r.id)).size).toBe(5);

		expect({
			accounts: db.$client
				.prepare(
					'SELECT id, name, type, opening_balance_cents, opening_date, interest_from FROM accounts'
				)
				.all(),
			transactions: db.$client.prepare('SELECT * FROM transactions').all()
		}).toEqual(before);
		expect(db.$client.pragma('foreign_key_check')).toEqual([]);
	});

	it('works on a database without interest', () => {
		account(1, 'checking', '2026-01-01', null, null);
		migrate();
		expect(db.$client.prepare('SELECT count(*) AS n FROM interest_rates').get()).toEqual({ n: 0 });
	});
});
