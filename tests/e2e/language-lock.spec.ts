import Database from 'better-sqlite3';
import { expect, test } from './test.ts';
import { TEST_PASSWORD } from './helpers.ts';

// Sign-in, settings and app lock in English. What a page without a connection
// says is in offline.spec.ts.
function change(settings: Record<string, unknown>) {
	const db = new Database('tests/e2e/.data/db/finanzen.db', { fileMustExist: true, timeout: 5000 });
	try {
		const save = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
		for (const [key, value] of Object.entries(settings)) save.run(key, JSON.stringify(value));
	} finally {
		db.close();
	}
}

// signed out, so that the other tests keep their session
test.use({ storageState: { cookies: [], origins: [] } });
test.afterEach(() => change({ language: 'de', lock_after: 'aus' }));

test('English: sign in, change a setting, lock and unlock', async ({ page }) => {
	change({ language: 'en' });
	await page.goto('/einstellungen');
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
	await page.getByLabel('Password').fill('wrong-password');
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await expect(page.getByRole('alert').first()).toHaveText('The password is not correct.');
	await page.getByLabel('Password').fill(TEST_PASSWORD);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();

	await expect(page).toHaveURL('/einstellungen');
	await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
	const reminder = page.getByRole('switch', { name: 'Remind me to make a copy' });
	const before = await reminder.isChecked();
	for (const checked of [!before, before]) {
		await reminder.click();
		await expect(page.getByTestId('toast').last()).toContainText('Saved');
		await expect(reminder).toBeChecked({ checked });
	}

	// messages of the server next to the fields
	await page.getByRole('button', { name: 'Change password' }).click();
	const sheet = page.getByRole('dialog', { name: 'Change password' });
	await sheet.getByLabel('Current password').fill(TEST_PASSWORD);
	await sheet.getByLabel('New password', { exact: true }).fill('another-password-1');
	await sheet.getByLabel('Repeat new password').fill('another-password-2');
	await sheet.getByRole('button', { name: 'Change password' }).click();
	await expect(sheet.getByRole('alert').first()).toHaveText('The two passwords do not match.');

	change({ lock_after: 'sofort' });
	await page.evaluate(() => fetch('/api/sperre/pause', { method: 'POST' }));
	await page.goto('/konten');
	await expect(page).toHaveURL(/\/sperre\?redirectTo=%2Fkonten$/);
	await expect(page.getByRole('heading', { name: 'Locked' })).toBeVisible();
	await page.getByRole('button', { name: 'Unlock with password' }).click();
	await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
	await page.getByRole('button', { name: 'Unlock', exact: true }).click();
	await expect(page).toHaveURL('/konten');
	await expect(page.getByRole('heading', { name: 'Accounts', level: 1 })).toBeVisible();
});
