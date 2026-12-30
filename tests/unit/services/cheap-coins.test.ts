// Coins that cost far less than 0,0001 € (invented prices). Until December 2026 a price
// had four decimals: 320 million coins at 0,000005 € could not be entered, and 0,00005 € counted
// as 0,0001 €.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../../../src/lib/db/client.ts';
import { runMigrations } from '../../../src/lib/db/migrate.ts';
import { cents, formatPrice, parsePrice, priceE4, units } from '../../../src/lib/money/index.ts';
import { yahooAdapter } from '../../../src/lib/prices/yahoo.ts';
import { createAccount } from '../../../src/lib/server/services/accounts.ts';
import { depotPerformance } from '../../../src/lib/server/services/analysis.ts';
import {
	createSecurity,
	createTrade,
	deleteTrade,
	depotTotals,
	getSecurity,
	getTrade,
	listPositions,
	listPrices,
	listTrades,
	setFxRate,
	setPrice,
	updateTrade,
	type TradeInput
} from '../../../src/lib/server/services/portfolio.ts';
import { fetchPricesFor } from '../../../src/lib/server/services/price-fetch.ts';
import {
	purchaseFromJson,
	purchaseToJson
} from '../../../src/lib/server/services/savings-plans.ts';
import { createTestDb, MIGRATIONS_DIR, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
let wallet: string;
const coin = (currency = 'EUR') =>
	createSecurity(test.db, {
		name: `Mustercoin ${currency}`,
		isin: null,
		symbol: `MUSTER-${currency}`,
		kind: 'crypto',
		currency,
		priceFetch: true
	});
const buy = (securityId: string, extra: Partial<TradeInput>): TradeInput => ({
	accountId: wallet,
	securityId,
	date: '2026-10-01',
	type: 'buy',
	quantity: units(320_000_000),
	price: null,
	amountCents: null,
	feesCents: cents(0),
	taxesCents: cents(0),
	splitRatio: null,
	note: null,
	cashAccountId: null,
	...extra
});
const price = (text: string) => parsePrice(text)!;

beforeEach(() => {
	test = createTestDb();
	wallet = createAccount(test.db, {
		name: 'Wallet',
		bankId: null,
		type: 'crypto_wallet',
		openingBalanceCents: cents(0),
		openingDate: '2026-01-01',
		includeInNetWorth: true
	});
});
afterEach(() => test.cleanup());

describe('very cheap coins', () => {
	it('320.000.000 × 0,000005 € = 1.600 €', () => {
		const id = createTrade(test.db, buy(coin(), { price: price('0,000005') }));
		expect(getTrade(test.db, id)).toMatchObject({
			amountCents: 160_000,
			price: price('0,000005')
		});
		expect(listTrades(test.db)[0].price).toBe(price('0,000005'));
		expect(depotTotals(test.db)).toMatchObject({ valueCents: 160_000, gainCents: 0 });
	});

	it('the total gives the exact price, and a new price the exact value', () => {
		const id = coin();
		createTrade(test.db, buy(id, { amountCents: cents(160_000) }));
		expect(formatPrice(listPositions(test.db)[0].averagePrice!)).toBe('0,000005\u00a0€');
		expect(depotTotals(test.db)).toMatchObject({ valueCents: 160_000, gainCents: 0 });
		// + 10 %
		setPrice(test.db, id, '2026-11-01', price('0,0000055'), 'manual');
		expect(depotTotals(test.db)).toMatchObject({ valueCents: 176_000, gainCents: 16_000 });
		expect(depotPerformance(test.db, 'Max', '2026-11-02').total).toMatchObject({
			gainCents: 16_000,
			ttwrorBp: 1_000
		});
	});

	it('a corrected or deleted purchase takes its price with it', () => {
		const id = coin();
		const trade = createTrade(test.db, buy(id, { price: price('0,00005') }));
		updateTrade(
			test.db,
			trade,
			buy(id, { price: price('0,000005'), amountCents: cents(1_600_000) })
		);
		expect(getTrade(test.db, trade)?.amountCents).toBe(160_000);
		expect(listPrices(test.db, id).map((p) => p.close)).toEqual([price('0,000005')]);
		deleteTrade(test.db, trade);
		expect(listPrices(test.db, id)).toEqual([]);
	});

	it('loads prices in dollars and converts them', async () => {
		const id = coin('USD');
		createTrade(test.db, buy(id, { amountCents: cents(100_000) }));
		setFxRate(test.db, '2026-09-30', 'USD', 1_250_000);
		const day = Date.parse('2026-10-05T00:00:00Z') / 1000;
		const adapter = yahooAdapter(
			(async () =>
				new Response(
					JSON.stringify({
						chart: {
							result: [
								{
									meta: { currency: 'USD', gmtoffset: 0 },
									timestamp: [day],
									// what a 32-bit float makes of 0,000005
									indicators: { quote: [{ close: [Math.fround(0.000005)] }] }
								}
							]
						}
					})
				)) as typeof fetch
		);
		await fetchPricesFor(test.db, getSecurity(test.db, id)!, adapter, '2026-10-06');
		expect(listPrices(test.db, id)[0].close).toBe(price('0,000005'));
		// 320.000.000 × 0,000005 $ = 1.600 $ ÷ 1,25 = 1.280 €
		expect(depotTotals(test.db).valueCents).toBe(128_000);
	});

	it('a waiting purchase keeps the price, also one saved before', () => {
		const purchase = buy(coin(), { price: price('0,000005'), amountCents: cents(160_000) });
		expect(purchaseFromJson(purchaseToJson(purchase))).toEqual(purchase);
		const old = JSON.stringify({
			...purchase,
			price: undefined,
			quantity: '1000000000000000000',
			priceE4: 1_234_500
		});
		expect(purchaseFromJson(old)).toMatchObject({ quantity: units(1), price: priceE4(1_234_500) });
	});
});

describe('migration 0014', () => {
	it('adds empty columns and leaves every stored price as it is', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finanzen-prices-'));
		const before = path.join(dir, 'migrations');
		fs.cpSync(MIGRATIONS_DIR, before, { recursive: true });
		const journal = path.join(before, 'meta', '_journal.json');
		const content = JSON.parse(fs.readFileSync(journal, 'utf8')) as { entries: { idx: number }[] };
		content.entries = content.entries.filter((entry) => entry.idx <= 13);
		fs.writeFileSync(journal, JSON.stringify(content));

		const db = openDatabase(path.join(dir, 'finanzen.db'));
		const backupDir = path.join(dir, 'backups');
		runMigrations(db, { migrationsDir: before, backupDir });
		const sql = db.$client;
		sql.exec(`
			INSERT INTO accounts (id, name, type, opening_balance_cents, opening_date)
				VALUES ('w', 'Wallet', 'crypto_wallet', 0, '2026-01-01');
			INSERT INTO securities (id, name, kind, currency) VALUES ('c', 'Mustercoin', 'crypto', 'EUR');
			INSERT INTO prices (security_id, date, close_e4, source) VALUES
				('c', '2026-02-01', 1, 'auto'), ('c', '2026-02-02', 1234567, 'manual');
			INSERT INTO trades (id, account_id, security_id, date, type, quantity, price_e4, amount_cents,
				fees_cents, taxes_cents, created_at, updated_at)
				VALUES ('t', 'w', 'c', '2026-02-01', 'buy', '2000000000000000000', 1234567, 24691, 0, 0,
					'2026-02-01', '2026-02-01');
		`);
		const rows = () => ({
			prices: sql.prepare('SELECT security_id, date, close_e4, source FROM prices').all(),
			trades: sql.prepare('SELECT id, quantity, price_e4, amount_cents FROM trades').all()
		});
		const old = rows();
		runMigrations(db, { migrationsDir: MIGRATIONS_DIR, backupDir });
		expect(rows()).toEqual(old);
		expect(listPrices(db, 'c').map((p) => p.close)).toEqual([priceE4(1_234_567), priceE4(1)]);
		expect(getTrade(db, 't')?.price).toBe(priceE4(1_234_567));
		// 2 × 123,4567 € = 246,91 €
		expect(depotTotals(db).valueCents).toBe(24_691);
		sql.close();
		fs.rmSync(dir, { recursive: true, force: true });
	});
});
