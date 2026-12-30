import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openDatabase, type Db } from '../../../src/lib/db/client.ts';
import { runMigrations } from '../../../src/lib/db/migrate.ts';
import { MIGRATIONS_DIR } from '../../fixtures/db.ts';

/** Migration 0012 only adds the tax details: nothing that exists may change (invented data). */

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
	journal.entries = journal.entries.filter((entry) => entry.idx <= 11);
	fs.writeFileSync(journalFile, JSON.stringify(journal));
	db = openDatabase(path.join(dir, 'finanzen.db'));
	runMigrations(db, { migrationsDir: old, backupDir: path.join(dir, 'backups') });
});

afterEach(() => {
	db.$client.close();
	fs.rmSync(dir, { recursive: true, force: true });
});

it('adds the tax details without touching banks and securities', () => {
	const sql = db.$client;
	sql.prepare(`INSERT INTO banks (id, name, short) VALUES (?, 'Testbank', 'TB')`).run(id(1));
	sql
		.prepare(
			`INSERT INTO securities (id, name, isin, kind) VALUES (?, 'Test ETF', 'IE0000000001', 'etf')`
		)
		.run(id(2));
	const bank = sql.prepare('SELECT * FROM banks').all();
	const security = sql.prepare('SELECT * FROM securities').all() as object[];

	runMigrations(db, { migrationsDir: MIGRATIONS_DIR, backupDir: path.join(dir, 'backups') });

	expect(sql.prepare('SELECT * FROM banks').all()).toEqual(bank);
	expect(sql.prepare('SELECT * FROM securities').all()).toEqual(
		security.map((row) => ({ ...row, tax_class: null }))
	);
	expect(sql.prepare('SELECT count(*) AS n FROM bank_tax_years').get()).toEqual({ n: 0 });
	expect(sql.pragma('foreign_key_check')).toEqual([]);
});
