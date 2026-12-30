import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openDatabase, type Db } from '../../../src/lib/db/client.ts';
import { runMigrations } from '../../../src/lib/db/migrate.ts';
import { quantityOn } from '../../../src/lib/domain/asset-price.ts';
import { units } from '../../../src/lib/money/index.ts';
import { getPriceLink } from '../../../src/lib/server/services/asset-prices.ts';
import { MIGRATIONS_DIR } from '../../fixtures/db.ts';

/** Migration 0015 only adds an empty table: linked assets keep their quantity (invented data). */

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
	journal.entries = journal.entries.filter((entry) => entry.idx <= 14);
	fs.writeFileSync(journalFile, JSON.stringify(journal));
	db = openDatabase(path.join(dir, 'finanzen.db'));
	runMigrations(db, { migrationsDir: old, backupDir: path.join(dir, 'backups') });
});

afterEach(() => {
	db.$client.close();
	fs.rmSync(dir, { recursive: true, force: true });
});

it('adds the history of quantities without touching price-linked assets', () => {
	const sql = db.$client;
	sql
		.prepare(
			`INSERT INTO accounts (id, name, type, opening_balance_cents, opening_date)
			 VALUES (?, 'Testgold', 'asset', 0, '2026-01-01')`
		)
		.run(id(1));
	sql
		.prepare(
			`INSERT INTO securities (id, name, isin, kind) VALUES (?, 'Test Gold', NULL, 'commodity')`
		)
		.run(id(2));
	sql
		.prepare(
			`INSERT INTO asset_price_links (id, account_id, source, security_id, quantity, unit, price_unit, created_at, updated_at)
			 VALUES (?, ?, 'gold', ?, '2000000000000000000', 'oz', 'oz', '', '')`
		)
		.run(id(3), id(1), id(2));
	const tables = ['accounts', 'securities', 'asset_price_links', 'asset_valuations'];
	const read = () => tables.map((table) => sql.prepare(`SELECT * FROM ${table}`).all());
	const before = read();

	runMigrations(db, { migrationsDir: MIGRATIONS_DIR, backupDir: path.join(dir, 'backups') });

	expect(read()).toEqual(before);
	expect(sql.prepare('SELECT count(*) AS n FROM asset_quantity_changes').get()).toEqual({ n: 0 });
	expect(sql.pragma('foreign_key_check')).toEqual([]);
	// the quantity of today is the one at the start
	const link = getPriceLink(db, id(1))!;
	expect(quantityOn(link, link.changes, '2026-01-01')).toBe(units(2));
	expect(quantityOn(link, link.changes, '2026-12-24')).toBe(units(2));
});
