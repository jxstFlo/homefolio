import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBackup } from '../../../src/lib/db/backup.ts';
import { openDatabase } from '../../../src/lib/db/client.ts';
import { createBackupKey, encryptBackup } from '../../../src/lib/server/backup-crypto.ts';
import { createSession } from '../../../src/lib/server/auth/sessions.ts';
import { createUser, verifyLogin } from '../../../src/lib/server/auth/users.ts';
import { getSetting, setSetting } from '../../../src/lib/server/settings.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

/** scripts/restore-backup.mjs: the way back when the app no longer starts. */
let test: TestDb;
let backup: string;
beforeEach(async () => {
	test = createTestDb();
	const user = await createUser(test.db, 'altes-passwort-1');
	createSession(test.db, user.id, 'x');
	setSetting(test.db, 'theme', 'dark');
	backup = createBackup(test.db.$client, test.backupDir, 'auto', new Date(2026, 11, 10, 3)).name;
	setSetting(test.db, 'theme', 'light');
});
afterEach(() => {
	if (!test.db.$client.open) fs.rmSync(test.dir, { recursive: true, force: true });
	else test.cleanup();
});

/** Runs the command; `typed` is what is entered when it asks for the password. */
function script(...args: string[]): Promise<{ code: number; output: string }> {
	return scriptWithPassword('', ...args);
}

function scriptWithPassword(typed: string, ...args: string[]) {
	return new Promise<{ code: number; output: string }>((resolve) => {
		const child = spawn('node', [path.resolve('scripts/restore-backup.mjs'), ...args], {
			env: { ...process.env, DATA_DIR: test.dir, BACKUP_DIR: test.backupDir }
		});
		let output = '';
		for (const stream of [child.stdout, child.stderr])
			stream.on('data', (chunk) => (output += String(chunk)));
		// the command may end before it asks
		child.stdin.on('error', () => {});
		child.stdin.end(typed);
		child.on('close', (code) => resolve({ code: code ?? -1, output }));
	});
}

const live = () => path.join(test.dir, 'finanzen.db');
const aside = () => fs.readdirSync(test.dir).filter((name) => name.startsWith('beiseite-'));

describe('restore-backup.mjs', () => {
	it('lists the backups and says which ones are usable', async () => {
		fs.writeFileSync(path.join(test.backupDir, 'finanzen-auto-2026-12-11_03-00-00.db'), 'kaputt');
		const { output } = await script();
		expect(output).toMatch(/2026-12-10_03-00-00\.db .* in Ordnung/);
		expect(output).toMatch(/2026-12-11_03-00-00\.db .* beschädigt/);
	});

	it('lists the newest first, by the date in the name', async () => {
		const older = createBackup(
			test.db.$client,
			test.backupDir,
			'manuell',
			new Date(2026, 11, 9, 20)
		);
		const own = path.join(test.backupDir, 'eigene-kopie.db');
		fs.copyFileSync(older.path, own);
		fs.utimesSync(own, new Date(2026, 11, 9, 22), new Date(2026, 11, 9, 22));
		// copying the folder gave the older one the newer file date
		const copied = new Date(2026, 11, 20);
		fs.utimesSync(older.path, copied, copied);
		const { output } = await script();
		expect(output.match(/\S+\.db/g)).toEqual([backup, 'eigene-kopie.db', older.name]);
	});

	it('replaces a destroyed database and its side files, and keeps them aside', async () => {
		test.db.$client.close();
		fs.writeFileSync(live(), 'zerstört');
		fs.writeFileSync(`${live()}-wal`, 'rest');
		expect(await script(backup)).toMatchObject({ code: 0 });

		expect(fs.existsSync(`${live()}-wal`)).toBe(false);
		expect(fs.readdirSync(path.join(test.dir, aside()[0])).sort()).toEqual([
			'finanzen.db',
			'finanzen.db-wal'
		]);
		const restored = openDatabase(live());
		expect(getSetting(restored, 'theme')).toBe('dark');
		expect(await verifyLogin(restored, 'altes-passwort-1')).not.toBeNull();
		expect(restored.$client.prepare('SELECT count(*) AS n FROM sessions').get()).toEqual({ n: 0 });
		restored.$client.close();
		// the backup itself stays as it was
		expect(fs.existsSync(path.join(test.backupDir, backup))).toBe(true);
	});

	/** Two of each: "alt" is removed after the backup (lost iPhone), "neu" stays. */
	function addLogins() {
		const { $client } = test.db;
		const user = $client.prepare('SELECT id FROM users').pluck().get();
		for (const name of ['alt', 'neu']) {
			$client
				.prepare(
					'INSERT INTO passkeys (id, user_id, credential_id, public_key, counter, created_at) VALUES (?, ?, ?, ?, 0, ?)'
				)
				.run(name, user, name, 'x', '2026-12-01');
			$client
				.prepare('INSERT INTO api_tokens (id, name, token_hash, created_at) VALUES (?, ?, ?, ?)')
				.run(name, name, name, '2026-12-01');
			$client
				.prepare(
					'INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)'
				)
				.run(name, name, 'x', 'x', '2026-12-01');
		}
		return createBackup($client, test.backupDir, 'manuell', new Date(2026, 11, 11, 3)).name;
	}

	function restoredLogins() {
		const db = openDatabase(live());
		const ids = ['passkeys', 'api_tokens', 'push_subscriptions'].map((table) =>
			db.$client.prepare(`SELECT id FROM ${table} ORDER BY id`).pluck().all()
		);
		db.$client.close();
		return ids;
	}

	it('keeps logins removed that were removed after the backup', async () => {
		const file = addLogins();
		for (const table of ['passkeys', 'api_tokens', 'push_subscriptions'])
			test.db.$client.prepare(`DELETE FROM ${table} WHERE id = 'alt'`).run();
		test.db.$client.close();
		const { code, output } = await script(file);
		expect(code).toBe(0);
		expect(output).not.toContain('Wichtig');
		expect(restoredLogins()).toEqual([['neu'], ['neu'], ['neu']]);
	});

	it('asks to check the logins when the current database is unreadable', async () => {
		const file = addLogins();
		test.db.$client.close();
		fs.writeFileSync(live(), 'zerstört');
		const { code, output } = await script(file);
		expect(code).toBe(0);
		expect(output).toContain('Entferne in den Einstellungen Passkeys');
		// another device cannot be removed in the settings, so nobody gets messages until signed up again
		expect(restoredLogins()).toEqual([['alt', 'neu'], ['alt', 'neu'], []]);
	});

	it('refuses while the app is running', async () => {
		const result = await script(backup);
		expect(result.code).toBe(1);
		expect(result.output).toContain('Die App läuft noch');
		expect(getSetting(test.db, 'theme')).toBe('light');
		expect(aside()).toHaveLength(0);
	});

	it('refuses a damaged or unknown file and changes nothing', async () => {
		test.db.$client.close();
		const before = fs.readFileSync(live());
		const broken = path.join(test.backupDir, 'finanzen-auto-2026-12-11_03-00-00.db');
		fs.writeFileSync(
			broken,
			fs.readFileSync(path.join(test.backupDir, backup)).subarray(0, 60_000)
		);
		expect((await script(path.basename(broken))).output).toContain('nicht einspielen');
		expect((await script('gibt-es-nicht.db')).output).toContain('gibt es nicht');
		expect(fs.readFileSync(live()).equals(before)).toBe(true);
	});

	describe('with a backup that was downloaded in the app', { timeout: 30_000 }, () => {
		const PASSWORD = 'Grün-und-1-Käse';
		let file: string;
		beforeEach(async () => {
			const plain = fs.readFileSync(path.join(test.backupDir, backup));
			file = 'finanzen-manuell-2026-12-12_18-00-00.db.verschluesselt';
			fs.writeFileSync(
				path.join(test.backupDir, file),
				encryptBackup(plain, await createBackupKey(PASSWORD))
			);
		});

		it('lists it by its date', async () => {
			const { output } = await script();
			expect(output).toMatch(/verschluesselt .* mit Passwort geschützt\n.*2026-12-10/);
		});

		it('asks for the password and restores it, also without a current database', async () => {
			test.db.$client.close();
			for (const name of fs.readdirSync(test.dir))
				if (name.startsWith('finanzen.db')) fs.rmSync(path.join(test.dir, name));
			// a terminal may send "ü" as two characters
			const typed = PASSWORD.normalize('NFD');
			const result = await scriptWithPassword(`${typed}\n`, file);
			expect(result.output).toContain(`Eingespielt: ${file}`);
			expect(result.output).not.toContain('Käse');
			const restored = openDatabase(live());
			expect(getSetting(restored, 'theme')).toBe('dark');
			restored.$client.close();
		});

		it('changes nothing with a wrong password or none', async () => {
			test.db.$client.close();
			const before = fs.readFileSync(live());
			for (const typed of ['falsch\n', '']) {
				const result = await scriptWithPassword(typed, file);
				expect(result.code).toBe(1);
				expect(result.output).toContain('Das Passwort passt nicht');
			}
			expect(fs.readFileSync(live()).equals(before)).toBe(true);
			expect(aside()).toHaveLength(0);
		});
	});
});
