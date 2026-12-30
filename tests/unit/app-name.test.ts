import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ACCOUNT_NAME, APP_NAME } from '#lib/app-name.ts';
import { ENCRYPTED_MAGIC } from '#lib/backup-format.ts';
import { createBackup } from '#lib/db/backup.ts';
import { LANGUAGE_COOKIE } from '#lib/language-cookie.ts';
import { PRIVACY_COOKIE } from '#lib/privacy-cookie.ts';
import { registrationOptions } from '#lib/server/auth/passkeys.ts';
import { SESSION_COOKIE } from '#lib/server/auth/sessions.ts';
import { createUser } from '#lib/server/auth/users.ts';
import { createTestDb, type TestDb } from '../fixtures/db.ts';

const read = (file: string) => fs.readFileSync(file, 'utf8');

describe('name of the app', () => {
	it('is the one under the icon on the home screen', () => {
		expect(APP_NAME).toBe('Homefolio');
		expect(read('src/app.html')).toContain(
			`<meta name="apple-mobile-web-app-title" content="${APP_NAME}" />`
		);
		// the manifests: app-icon.test.ts
	});
});

// The former name of the app was "Finanzen". Existing installations, devices and old files still know
// these names: with other ones, data would be lost or no longer found.
describe('names that stay after the app was renamed', () => {
	let test: TestDb;
	beforeEach(() => (test = createTestDb()));
	afterEach(() => test.cleanup());

	it('cookies: devices stay signed in and keep their settings', () => {
		expect([SESSION_COOKIE, LANGUAGE_COOKIE, PRIVACY_COOKIE]).toEqual([
			'finanzen_session',
			'finanzen_language',
			'finanzen_privacy'
		]);
	});

	it('the offline queue on the device', () => {
		expect(read('src/lib/offline/outbox.ts')).toContain("const DB_NAME = 'finanzen';");
	});

	it('the database and the backups', () => {
		expect(read('src/lib/server/env.ts')).toContain("path.join(dataDir, 'finanzen.db')");
		const backup = createBackup(test.db.$client, test.backupDir, 'auto');
		expect(backup.name).toMatch(/^finanzen-auto-[\d_-]+\.db$/);
	});

	it('the first line of a downloaded backup, in the app and in restore-backup.mjs', () => {
		expect(ENCRYPTED_MAGIC).toBe('FINANZEN-SICHERUNG VERSCHLUESSELT 1\n');
		expect(read('scripts/restore-backup.mjs')).toContain(
			String.raw`Buffer.from('FINANZEN-SICHERUNG VERSCHLUESSELT 1\n', 'latin1')`
		);
	});

	it('the user name of the password and of Face ID; only the shown name is new', async () => {
		expect(ACCOUNT_NAME).toBe('Finanzen');
		const { id: userId } = await createUser(test.db, 'geheimes-passwort');
		const options = await registrationOptions(test.db, userId, 'https://app.example');
		expect(options.rp).toEqual({ id: 'app.example', name: 'Homefolio' });
		expect(options.user.name).toBe('Finanzen');
		expect(Buffer.from(options.user.id, 'base64url').toString()).toBe(userId);
	});
});
