import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackup } from '../../../src/lib/db/backup.ts';
import type { Db } from '../../../src/lib/db/client.ts';
import { runMigrations } from '../../../src/lib/db/migrate.ts';
import { createSession, validateSession } from '../../../src/lib/server/auth/sessions.ts';
import { createUser } from '../../../src/lib/server/auth/users.ts';
import { cents, units } from '../../../src/lib/money/index.ts';
import { createAccount } from '../../../src/lib/server/services/accounts.ts';
import {
	deleteQuantityChange,
	getPriceLink,
	savePriceLink,
	saveQuantityChange
} from '../../../src/lib/server/services/asset-prices.ts';
import { createApiToken, verifyApiToken } from '../../../src/lib/server/services/api-tokens.ts';
import {
	hasPushSubscription,
	removePushSubscription,
	savePushSubscription
} from '../../../src/lib/server/services/notifications.ts';
import { MIGRATIONS_DIR } from '../../fixtures/db.ts';

// Restoring works on the app's own database file, so this test gives it a temporary folder.
let dir: string;
let backupDir: string;
let server: typeof import('../../../src/lib/server/db.ts');
let restore: typeof import('../../../src/lib/server/restore.ts');

beforeEach(async () => {
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finanzen-restore-'));
	backupDir = path.join(dir, 'backups');
	vi.stubEnv('DATA_DIR', path.join(dir, 'data'));
	vi.stubEnv('BACKUP_DIR', backupDir);
	vi.stubEnv('MIGRATIONS_DIR', MIGRATIONS_DIR);
	vi.resetModules();
	server = await import('../../../src/lib/server/db.ts');
	restore = await import('../../../src/lib/server/restore.ts');
	runMigrations(server.getDb(), { migrationsDir: MIGRATIONS_DIR, backupDir });
});
afterEach(() => {
	server.getDb().$client.close();
	delete (globalThis as { __finanzenDb?: Db }).__finanzenDb;
	vi.unstubAllEnvs();
	fs.rmSync(dir, { recursive: true, force: true });
});

const backupBytes = () =>
	fs.readFileSync(createBackup(server.getDb().$client, backupDir, 'manuell').path);
const addPasskey = (userId: string, credentialId: string) =>
	server
		.getDb()
		.$client.prepare(
			"INSERT INTO passkeys (id, user_id, credential_id, public_key, created_at) VALUES (?, ?, ?, 'x', '2026-12-01')"
		)
		.run(credentialId, userId, credentialId);
const passkeyIds = () =>
	server
		.getDb()
		.$client.prepare('SELECT credential_id FROM passkeys ORDER BY credential_id')
		.pluck()
		.all();
const push = (name: string) => ({
	endpoint: `https://push.example/${name}`,
	p256dh: 'x',
	auth: 'y'
});

describe('restoring a backup', () => {
	it('does not sign devices in again', async () => {
		const user = await createUser(server.getDb(), 'geheim-123');
		const lost = createSession(server.getDb(), user.id, null);
		const bytes = backupBytes();

		restore.restoreBackup(bytes);

		expect(validateSession(server.getDb(), lost.token)).toBeNull();
	});

	it('brings back the purchases of a price-linked asset', async () => {
		await createUser(server.getDb(), 'geheim-123');
		const gold = createAccount(server.getDb(), {
			name: 'Testgold',
			bankId: null,
			type: 'asset',
			openingBalanceCents: cents(0),
			openingDate: '2026-11-01',
			includeInNetWorth: true
		});
		savePriceLink(server.getDb(), gold, {
			source: 'gold',
			ticker: null,
			currency: 'USD',
			quantity: units(2),
			unit: 'oz',
			priceUnit: 'oz',
			finenessE4: null,
			premiumBp: 0
		});
		const entry = { date: '2026-11-12', quantity: units(1), note: 'Test' };
		expect(saveQuantityChange(server.getDb(), gold, null, entry)).toBeNull();
		const saved = getPriceLink(server.getDb(), gold)!.changes;
		const bytes = backupBytes();
		expect(deleteQuantityChange(server.getDb(), gold, saved[0].id)).toBeNull();

		restore.restoreBackup(bytes);

		expect(getPriceLink(server.getDb(), gold)!.changes).toEqual(saved);
	});

	it('does not bring back passkeys, access keys and devices that were removed since', async () => {
		const user = await createUser(server.getDb(), 'geheim-123');
		addPasskey(user.id, 'keep');
		addPasskey(user.id, 'lost');
		const kept = createApiToken(server.getDb(), 'iPhone');
		const removed = createApiToken(server.getDb(), 'altes iPhone');
		savePushSubscription(server.getDb(), push('keep'), null);
		savePushSubscription(server.getDb(), push('lost'), null);
		const bytes = backupBytes();

		const sqlite = server.getDb().$client;
		sqlite.prepare("DELETE FROM passkeys WHERE credential_id = 'lost'").run();
		sqlite.prepare('DELETE FROM api_tokens WHERE id = ?').run(removed.id);
		removePushSubscription(server.getDb(), push('lost').endpoint);
		restore.restoreBackup(bytes);

		const db = server.getDb();
		expect(passkeyIds()).toEqual(['keep']);
		expect(verifyApiToken(db, `Bearer ${kept.token}`)).not.toBeNull();
		expect(verifyApiToken(db, `Bearer ${removed.token}`)).toBeNull();
		expect(hasPushSubscription(db, push('keep').endpoint)).toBe(true);
		expect(hasPushSubscription(db, push('lost').endpoint)).toBe(false);
	});

	it('keeps the logins of the backup when moving to a new server', async () => {
		const user = await createUser(server.getDb(), 'geheim-123');
		addPasskey(user.id, 'phone');
		const token = createApiToken(server.getDb(), 'iPhone');
		const bytes = backupBytes();

		// the new server was set up with its own password: another user, no passkeys
		server.getDb().$client.exec('DELETE FROM users; DELETE FROM api_tokens;');
		await createUser(server.getDb(), 'anderes-123');
		restore.restoreBackup(bytes);

		expect(passkeyIds()).toEqual(['phone']);
		expect(verifyApiToken(server.getDb(), `Bearer ${token.token}`)).not.toBeNull();
	});

	it('leaves the current data alone when the backup cannot be brought up to date', async () => {
		await createUser(server.getDb(), 'geheim-123');
		const broken = path.join(dir, 'broken.db');
		fs.writeFileSync(broken, backupBytes());
		const sqlite = new Database(broken);
		sqlite.exec('DELETE FROM __drizzle_migrations');
		sqlite.close();
		server.getDb().$client.exec("INSERT INTO settings (key, value) VALUES ('marker', '1')");

		expect(() => restore.restoreBackup(fs.readFileSync(broken))).toThrow(restore.RestoreError);

		const marker = server
			.getDb()
			.$client.prepare("SELECT value FROM settings WHERE key = 'marker'")
			.pluck()
			.get();
		expect(marker).toBe('1');
		// nothing is left behind next to the database
		expect(
			fs.readdirSync(path.join(dir, 'data')).filter((name) => name.startsWith('restore-'))
		).toEqual([]);
	});
});
