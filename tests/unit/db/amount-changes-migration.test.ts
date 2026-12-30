import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openDatabase, type Db } from '../../../src/lib/db/client.ts';
import { runMigrations } from '../../../src/lib/db/migrate.ts';
import { MIGRATIONS_DIR } from '../../fixtures/db.ts';

/** Migration 0013 only adds the planned amounts: standing orders keep their amount (invented data). */

let dir: string;
let db: Db;
const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;

beforeEach(() => {
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finanzen-migration-'));
	const old = path.join(dir, 'migrations');
	fs.cpSync(MIGRATIONS_DIR, old, { recursive: true });
	const journalFile = path.join(old, 'meta', '_journal.json');
	const journal = JSON.parse(fs.readFileSync(journalFile, 'utf8')) as {
		entries: { idx: number }[];
	};
	journal.entries = journal.entries.filter((entry) => entry.idx <= 12);
	fs.writeFileSync(journalFile, JSON.stringify(journal));
	db = openDatabase(path.join(dir, 'finanzen.db'));
	runMigrations(db, { migrationsDir: old, backupDir: path.join(dir, 'backups') });
});

afterEach(() => {
	db.$client.close();
	fs.rmSync(dir, { recursive: true, force: true });
});

it('adds the planned amounts without touching standing orders and savings plans', () => {
	const sql = db.$client;
	sql
		.prepare(
			`INSERT INTO accounts (id, name, type, opening_balance_cents, opening_date)
			 VALUES (?, 'Testkonto', 'checking', 0, '2026-01-01')`
		)
		.run(id(1));
	sql
		.prepare(`INSERT INTO securities (id, name, isin, kind) VALUES (?, 'Test ETF', NULL, 'etf')`)
		.run(id(2));
	sql
		.prepare(
			`INSERT INTO recurring (id, name, account_id, type, amount_cents, interval, day_of_month, start_date, next_due_date)
			 VALUES (?, 'Testabo', ?, 'expense', 1399, 'monthly', 1, '2026-01-01', '2027-01-01')`
		)
		.run(id(3), id(1));
	sql
		.prepare(
			`INSERT INTO savings_plans (id, account_id, security_id, amount_cents, interval, day_of_month, start_date, next_due_date)
			 VALUES (?, ?, ?, 5000, 'monthly', 1, '2026-01-01', '2027-01-01')`
		)
		.run(id(4), id(1), id(2));
	const tables = ['accounts', 'recurring', 'savings_plans', 'pending_bookings'];
	const read = () => tables.map((table) => sql.prepare(`SELECT * FROM ${table}`).all());
	const before = read();

	runMigrations(db, { migrationsDir: MIGRATIONS_DIR, backupDir: path.join(dir, 'backups') });

	expect(read()).toEqual(before);
	expect(sql.prepare('SELECT count(*) AS n FROM amount_changes').get()).toEqual({ n: 0 });
	expect(sql.pragma('foreign_key_check')).toEqual([]);

	const insert = sql.prepare(
		`INSERT INTO amount_changes (id, recurring_id, savings_plan_id, valid_from, amount_cents, created_at, updated_at)
		 VALUES (?, ?, ?, '2027-02-01', 1599, '', '')`
	);
	insert.run(id(5), id(3), null);
	insert.run(id(6), null, id(4));
	// one amount per day, and always exactly one owner
	expect(() => insert.run(id(7), id(3), null)).toThrow(/UNIQUE/);
	expect(() => insert.run(id(8), id(3), id(4))).toThrow(/CHECK/);
	expect(() => insert.run(id(9), null, null)).toThrow(/CHECK/);
});
