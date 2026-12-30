import { execFileSync } from 'node:child_process';
import Database from 'better-sqlite3';
import type { Page } from '@playwright/test';
import { expect, test } from './test.ts';
import { TEST_PASSWORD } from './helpers.ts';

// The password is forgotten, reset on the server and set again. Failed attempts from before must
// not keep the new password out, and a lock screen that was still open must find its way.

const DATA_DIR = 'tests/e2e/.data/db';
const NEW_PASSWORD = 'Neues Paßwort 2 ';
const LOGIN_TABLES = ['users', 'sessions', 'passkeys'];

type Row = Record<string, unknown>;

function withDatabase<T>(work: (db: Database.Database) => T): T {
	const db = new Database(`${DATA_DIR}/finanzen.db`);
	db.pragma('foreign_keys = ON');
	try {
		return work(db);
	} finally {
		db.close();
	}
}

/** The command for a forgotten password. */
function resetPassword() {
	execFileSync('node', ['scripts/reset-password.mjs'], { env: { ...process.env, DATA_DIR } });
}

async function setPassword(page: Page, password: string) {
	await page.goto('/');
	await expect(page).toHaveURL('/setup');
	await page.getByLabel('Passwort', { exact: true }).fill(password);
	await page.getByLabel('Passwort wiederholen').fill(password);
	await page.getByRole('button', { name: 'Passwort festlegen' }).click();
	await expect(page).toHaveURL('/');
}

async function signIn(page: Page, password: string) {
	await page.goto('/login');
	await page.getByLabel('Passwort').fill(password);
	await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
}

/** Uses up all attempts: even the right password is refused now. */
async function lockSignIn(page: Page, rightPassword: string) {
	for (let i = 0; i < 5; i++) {
		await signIn(page, 'falsches-passwort');
		await expect(page.getByRole('alert').first()).toHaveText('Das Passwort stimmt nicht.');
	}
	await signIn(page, rightPassword);
	await expect(page.getByRole('alert').first()).toContainText('Zu viele Fehlversuche');
}

test.describe('forgotten password', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	// The other tests go on with their own sign-in: put it back afterwards.
	let before: Map<string, Row[]>;
	test.beforeEach(() => {
		before = withDatabase(
			(db) => new Map(LOGIN_TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all() as Row[]]))
		);
	});
	test.afterEach(() => {
		withDatabase((db) =>
			db.transaction(() => {
				db.prepare('DELETE FROM users').run();
				for (const [table, rows] of before)
					for (const row of rows) {
						const names = Object.keys(row);
						db.prepare(
							`INSERT INTO ${table} (${names.join()}) VALUES (${names.map((n) => '@' + n).join()})`
						).run(row);
					}
			})()
		);
	});

	test('the new password works at once, whatever was tried before', async ({ page }) => {
		await lockSignIn(page, TEST_PASSWORD);
		resetPassword();
		await setPassword(page, NEW_PASSWORD);

		await page.context().clearCookies();
		await signIn(page, TEST_PASSWORD);
		await expect(page.getByRole('alert').first()).toHaveText('Das Passwort stimmt nicht.');
		await signIn(page, NEW_PASSWORD);
		await expect(page).toHaveURL('/');
	});

	test('a password changed in the app works at once, too', async ({ page, browser }) => {
		await signIn(page, TEST_PASSWORD);
		await expect(page).toHaveURL('/');
		const other = await browser.newPage({ storageState: { cookies: [], origins: [] } });
		await lockSignIn(other, TEST_PASSWORD);

		const answer = await page.request.post('/einstellungen?/password', {
			headers: { origin: new URL(page.url()).origin, 'x-sveltekit-action': 'true' },
			form: {
				currentPassword: TEST_PASSWORD,
				password: NEW_PASSWORD,
				passwordConfirm: NEW_PASSWORD
			}
		});
		expect(await answer.text()).toContain('passwordChanged');

		await signIn(other, NEW_PASSWORD);
		await expect(other).toHaveURL('/');
		await other.close();
	});

	test('Face ID on a lock screen from before leads to the sign-in', async ({
		page,
		context,
		browser,
		browserName
	}, info) => {
		test.skip(
			browserName !== 'chromium' || info.project.name !== 'desktop',
			'virtual authenticator'
		);
		await signIn(page, TEST_PASSWORD);
		await expect(page).toHaveURL('/');
		const cdp = await context.newCDPSession(page);
		await cdp.send('WebAuthn.enable');
		const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
			options: {
				protocol: 'ctap2',
				transport: 'internal',
				hasResidentKey: true,
				hasUserVerification: true,
				isUserVerified: true
			}
		});
		await page.goto('/einstellungen');
		await page.getByRole('button', { name: 'Face ID einrichten' }).click();
		await expect(page.getByTestId('passkeys').getByRole('button').first()).toBeVisible();

		// Face ID is cancelled when the lock screen opens, so it stays open.
		await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
		withDatabase((db) => {
			db.prepare(
				"INSERT INTO settings (key, value) VALUES ('lock_after', '\"sofort\"') ON CONFLICT (key) DO UPDATE SET value = excluded.value"
			).run();
			db.prepare('UPDATE sessions SET unlocked_until = NULL').run();
		});
		try {
			await page.goto('/konten');
			await expect(page.getByTestId('unlock-face-id')).toBeEnabled();

			// meanwhile the password is reset and set again on another device
			resetPassword();
			const other = await browser.newPage({ storageState: { cookies: [], origins: [] } });
			await setPassword(other, NEW_PASSWORD);
			await other.close();

			await page.getByTestId('unlock-face-id').click();
			await expect(page).toHaveURL('/login?redirectTo=%2Fkonten');
			await page.getByLabel('Passwort').fill(NEW_PASSWORD);
			await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
			await expect(page).toHaveURL('/konten');
		} finally {
			withDatabase((db) =>
				db.prepare("UPDATE settings SET value = '\"aus\"' WHERE key = 'lock_after'").run()
			);
		}
	});
});
