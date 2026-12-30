import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../../../src/lib/db/client.ts';
import { runMigrations } from '../../../src/lib/db/migrate.ts';
import { cents, fromMicro, priceE4, units } from '../../../src/lib/money/index.ts';
import { getPriceLink, linkedValues } from '../../../src/lib/server/services/asset-prices.ts';
import {
	getSecurity,
	getTrade,
	listPositions,
	setPrice
} from '../../../src/lib/server/services/portfolio.ts';
import { resolvePendingPlan } from '../../../src/lib/server/services/savings-plans.ts';
import { MIGRATIONS_DIR } from '../../fixtures/db.ts';

/**
 * Until December 2026 quantities were INTEGER in 1/1.000.000. Migration 0007/0008 moves them to
 * TEXT in 10^-18. This test builds a database in the old state, fills it with invented data
 * and checks that every value arrives exactly.
 */

let dir: string;
let db: Db;
const NOW = '2026-11-01T10:00:00.000Z';

/** A copy of the migrations folder that ends with migration `last` (e.g. 6 = 0006). */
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

beforeEach(() => {
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finanzen-migration-'));
	db = openDatabase(path.join(dir, 'finanzen.db'));
	runMigrations(db, { migrationsDir: migrationsUpTo(6), backupDir: path.join(dir, 'backups') });
});

afterEach(() => {
	db.$client.close();
	fs.rmSync(dir, { recursive: true, force: true });
});

const ids = {
	depot: '01900000-0000-7000-8000-000000000001',
	asset: '01900000-0000-7000-8000-000000000002',
	etf: '01900000-0000-7000-8000-000000000003',
	btc: '01900000-0000-7000-8000-000000000004',
	gold: '01900000-0000-7000-8000-000000000005',
	buy: '01900000-0000-7000-8000-000000000006',
	sell: '01900000-0000-7000-8000-000000000007',
	dividend: '01900000-0000-7000-8000-000000000008',
	coin: '01900000-0000-7000-8000-000000000009',
	link: '01900000-0000-7000-8000-00000000000a',
	plan: '01900000-0000-7000-8000-00000000000b',
	pending: '01900000-0000-7000-8000-00000000000c'
};

function fillOldDatabase() {
	const sql = db.$client;
	const account = sql.prepare(
		`INSERT INTO accounts (id, name, type, opening_balance_cents, opening_date)
		 VALUES (?, ?, ?, 0, '2026-01-01')`
	);
	account.run(ids.depot, 'Depot', 'brokerage');
	account.run(ids.asset, 'Goldbarren', 'asset');
	const security = sql.prepare(
		`INSERT INTO securities (id, name, kind, currency, price_only) VALUES (?, ?, ?, ?, ?)`
	);
	security.run(ids.etf, 'Welt-ETF', 'etf', 'EUR', 0);
	security.run(ids.btc, 'Bitcoin', 'crypto', 'EUR', 0);
	security.run(ids.gold, 'Gold (Preis je Unze)', 'commodity', 'USD', 1);
	const trade = sql.prepare(
		`INSERT INTO trades (id, account_id, security_id, date, type, quantity_micro, price_e4,
		   amount_cents, fees_cents, taxes_cents, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
	);
	// 4,050223 shares bought, 1,5 sold; a dividend has no quantity
	trade.run(
		ids.buy,
		ids.depot,
		ids.etf,
		'2026-02-01',
		'buy',
		4_050_223,
		1_000_000,
		40_502,
		NOW,
		NOW
	);
	trade.run(
		ids.sell,
		ids.depot,
		ids.etf,
		'2026-03-01',
		'sell',
		1_500_000,
		1_100_000,
		16_500,
		NOW,
		NOW
	);
	trade.run(ids.dividend, ids.depot, ids.etf, '2026-04-01', 'dividend', null, null, 120, NOW, NOW);
	// the old scale: at most 6 decimals for Bitcoin, too
	trade.run(
		ids.coin,
		ids.depot,
		ids.btc,
		'2026-02-01',
		'buy',
		123_456,
		800_000_000,
		9_876,
		NOW,
		NOW
	);
	sql
		.prepare(
			`INSERT INTO asset_price_links (id, account_id, source, security_id, quantity_micro, unit,
			   price_unit, fineness_e4, premium_bp, created_at, updated_at)
			 VALUES (?, ?, 'gold', ?, 100000000, 'g', 'oz', 9999, 0, ?, ?)`
		)
		.run(ids.link, ids.asset, ids.gold, NOW, NOW);
	// a savings plan execution that waits for confirmation, saved in the old format
	sql
		.prepare(
			`INSERT INTO savings_plans (id, account_id, security_id, amount_cents, interval, start_date,
			   next_due_date)
			 VALUES (?, ?, ?, 5000, 'monthly', '2026-02-01', '2026-12-01')`
		)
		.run(ids.plan, ids.depot, ids.etf);
	sql
		.prepare(
			`INSERT INTO pending_bookings (id, savings_plan_id, due_date, payload) VALUES (?, ?, ?, ?)`
		)
		.run(
			ids.pending,
			ids.plan,
			'2026-11-01',
			JSON.stringify({
				accountId: ids.depot,
				securityId: ids.etf,
				date: '2026-11-01',
				type: 'buy',
				quantityMicro: 405_022,
				priceE4: 1_234_500,
				amountCents: 5_000,
				feesCents: 0,
				taxesCents: 0,
				splitRatio: null,
				note: 'Sparplan',
				cashAccountId: null,
				savingsPlanId: ids.plan
			})
		);
}

describe('migration of quantities to 10^-18', () => {
	it('keeps every quantity exactly', () => {
		fillOldDatabase();
		const result = runMigrations(db, {
			migrationsDir: MIGRATIONS_DIR,
			backupDir: path.join(dir, 'backups')
		});
		// 0007 (quantities) and every migration after it
		const journal = JSON.parse(
			fs.readFileSync(path.join(MIGRATIONS_DIR, 'meta/_journal.json'), 'utf8')
		) as { entries: { idx: number }[] };
		expect(result.applied).toBe(journal.entries.filter((entry) => entry.idx >= 7).length);
		expect(result.backup).not.toBeNull();

		// stored as text: the old value followed by 12 zeros
		const raw = db.$client
			.prepare('SELECT id, quantity, typeof(quantity) AS type FROM trades ORDER BY id')
			.all();
		expect(raw).toEqual([
			{ id: ids.buy, quantity: '4050223000000000000', type: 'text' },
			{ id: ids.sell, quantity: '1500000000000000000', type: 'text' },
			{ id: ids.dividend, quantity: null, type: 'null' },
			{ id: ids.coin, quantity: '123456000000000000', type: 'text' }
		]);
		const columns = db.$client.prepare("SELECT name FROM pragma_table_info('trades')").all();
		expect(columns).not.toContainEqual({ name: 'quantity_micro' });

		expect(getTrade(db, ids.buy)?.quantity).toBe(fromMicro(4_050_223));
		expect(getTrade(db, ids.dividend)?.quantity).toBeNull();
		const positions = listPositions(db);
		expect(positions.find((p) => p.securityId === ids.etf)?.quantity).toBe(fromMicro(2_550_223));
		expect(positions.find((p) => p.securityId === ids.btc)?.quantity).toBe(fromMicro(123_456));
	});

	it('gives crypto 8 decimals and everything else 6', () => {
		fillOldDatabase();
		runMigrations(db, { migrationsDir: MIGRATIONS_DIR, backupDir: path.join(dir, 'backups') });
		expect(getSecurity(db, ids.btc)?.quantityDecimals).toBe(8);
		expect(getSecurity(db, ids.etf)?.quantityDecimals).toBe(6);
		expect(getSecurity(db, ids.gold)?.quantityDecimals).toBe(6);
	});

	it('keeps price links of assets and their value', () => {
		fillOldDatabase();
		runMigrations(db, { migrationsDir: MIGRATIONS_DIR, backupDir: path.join(dir, 'backups') });
		expect(getPriceLink(db, ids.asset)?.quantity).toBe(units(100));
		db.$client
			.prepare("INSERT INTO fx_rates (date, currency, rate_e6) VALUES (?, 'USD', 1000000)")
			.run('2026-11-01');
		setPrice(db, ids.gold, '2026-11-01', priceE4(25_000_000), 'manual');
		// 100 g = 3,2150747 oz × 0,9999 × 2.500 € = 8.036,88 €
		expect(linkedValues(db, '2026-11-02').get(ids.asset)?.valueCents).toBe(cents(803_688));
	});

	it('still books a waiting savings plan execution saved in the old format', () => {
		fillOldDatabase();
		runMigrations(db, { migrationsDir: MIGRATIONS_DIR, backupDir: path.join(dir, 'backups') });
		expect(resolvePendingPlan(db, ids.pending, true)).toBe(true);
		const position = listPositions(db).find((p) => p.securityId === ids.etf);
		expect(position?.quantity).toBe(fromMicro(2_550_223 + 405_022));
	});
});
