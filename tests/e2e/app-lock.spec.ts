import Database from 'better-sqlite3';
import { expect, test } from './test.ts';
import { confirm, downloadBackup, setAppLock, toast, unlockWithPassword } from './helpers.ts';
import type { Page } from '@playwright/test';

// The other tests run with the lock off (first-run.setup.ts); these switch it on and off again.

/** What the app does when it goes to the background: the server locks the session at once. */
async function lockNow(page: Page) {
	await page.evaluate(() => fetch('/api/sperre/pause', { method: 'POST' }));
}

function setVisibility(page: Page, state: 'hidden' | 'visible') {
	return page.evaluate((value) => {
		Object.defineProperty(document, 'visibilityState', { value, configurable: true });
		Object.defineProperty(document, 'hidden', { value: value === 'hidden', configurable: true });
		document.dispatchEvent(new Event('visibilitychange'));
	}, state);
}

test('app lock: while locked the server sends no data – neither pages nor API', async ({
	page
}) => {
	await setAppLock(page, 'Sofort');
	try {
		await page.goto('/buchungen');
		await expect(page.getByRole('heading', { level: 1, name: 'Buchungen' })).toBeVisible();
		await lockNow(page);

		// API and page data: refused
		const api = await page.request.get('/api/payees');
		expect(api.status()).toBe(423);
		const pageData = await page.request.get('/konten/__data.json');
		expect(await pageData.text()).not.toContain('Girokonto');
		// the booking entry behind the lock is only for offline use
		const entry = await page.request.get('/sperre/buchung', { maxRedirects: 0 });
		expect(entry.status()).toBe(303);

		// Siri shortcut keeps working (it checks its own key: 401 without one, not 423)
		const shortcut = await page.request.post('/api/kurzbefehl/buchung', {
			data: { betrag: '1,00' },
			headers: { authorization: 'Bearer falsch' }
		});
		expect(shortcut.status()).toBe(401);

		// pages: the lock screen instead, without a single amount
		await page.goto('/konten');
		await expect(page).toHaveURL(/\/sperre\?redirectTo=%2Fkonten$/);
		await expect(page.getByTestId('lock-screen')).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Gesperrt' })).toBeVisible();
		await expect(page.locator('body')).not.toContainText('€');
		await expect(page.getByTestId('unlock-face-id')).toHaveCount(0); // no passkey set up

		// wrong password: stays locked
		await page.getByTestId('unlock-password').click();
		await page.getByLabel('Passwort', { exact: true }).fill('falsch-falsch');
		await page.getByRole('button', { name: 'Entsperren', exact: true }).click();
		await expect(page.getByRole('alert')).toContainText('Das Passwort stimmt nicht.');

		// right password: back to where the user was
		await page.getByLabel('Passwort', { exact: true }).fill('test-passwort-123');
		await page.getByRole('button', { name: 'Entsperren', exact: true }).click();
		await expect(page).toHaveURL('/konten');
		await expect(page.getByRole('heading', { level: 1, name: 'Konten' })).toBeVisible();
		expect((await page.request.get('/api/payees')).status()).toBe(200);
	} finally {
		await setAppLock(page, 'Aus');
	}
});

test('app lock: a prepared link cannot lead from the lock screen to another site', async ({
	page
}) => {
	// the lock is off here, so the lock screen goes straight on to its target
	const targets = [
		['/konten', 'Konten'],
		['https://example.org/', 'Übersicht'],
		['//example.org/', 'Übersicht'],
		['javascript:alert(1)', 'Übersicht']
	];
	for (const [target, title] of targets) {
		await page.goto('/sperre?redirectTo=' + encodeURIComponent(target));
		await expect(page).toHaveURL(title === 'Konten' ? '/konten' : '/');
		await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
		// wait until the app has started, so the next page load does not interrupt this one
		await expect(page.locator('html')).toHaveAttribute('data-ready', '1');
	}
});

test('app lock: the background covers the screen at once and locks on return', async ({ page }) => {
	await setAppLock(page, 'Sofort');
	try {
		await page.goto('/buchungen');
		await expect(page.getByRole('heading', { level: 1, name: 'Buchungen' })).toBeVisible();

		// to the background: covered right away (the app switcher shows no amounts)
		await setVisibility(page, 'hidden');
		await expect(page.locator('html')).toHaveAttribute('data-covered', '1');
		await expect(page.getByRole('heading', { level: 1, name: 'Buchungen' })).toBeHidden();
		await expect.poll(async () => (await page.request.get('/api/payees')).status()).toBe(423);

		// back: lock screen, then the same page again
		await setVisibility(page, 'visible');
		await expect(page).toHaveURL(/\/sperre\?redirectTo=%2Fbuchungen$/);
		await unlockWithPassword(page);
		await expect(page).toHaveURL('/buchungen');
		await expect(page.locator('html')).not.toHaveAttribute('data-covered', '1');
	} finally {
		await setAppLock(page, 'Aus');
	}

	// with the lock off, nothing is covered or locked
	await page.goto('/buchungen');
	await setVisibility(page, 'hidden');
	await expect(page.locator('html')).not.toHaveAttribute('data-covered', '1');
	await setVisibility(page, 'visible');
	await expect(page).toHaveURL('/buchungen');
});

test('app lock: "Nach 1 Minute" keeps the app open after a short switch', async ({ page }) => {
	await setAppLock(page, 'Nach 1 Minute');
	try {
		await page.goto('/buchungen');
		await setVisibility(page, 'hidden');
		await expect(page.locator('html')).toHaveAttribute('data-covered', '1');
		await setVisibility(page, 'visible');
		await expect(page.locator('html')).not.toHaveAttribute('data-covered', '1');
		await expect(page).toHaveURL('/buchungen');
		expect((await page.request.get('/api/payees')).status()).toBe(200);
	} finally {
		await setAppLock(page, 'Aus');
	}
});

test('app lock: a download is not taken for opening the app again', async ({ page }) => {
	await setAppLock(page, 'Sofort');
	try {
		await page.goto('/einstellungen');
		// unlocked a while ago: Safari asks for the file of a link like for a page
		const db = new Database('tests/e2e/.data/db/finanzen.db');
		db.prepare('UPDATE sessions SET unlocked_at = ?').run(
			new Date(Date.now() - 60_000).toISOString()
		);
		db.close();
		for (const name of ['Buchungen als CSV', 'Alle Daten als JSON']) {
			const [file] = await Promise.all([
				page.waitForEvent('download'),
				page.getByRole('link', { name }).click()
			]);
			expect(file.suggestedFilename()).toMatch(/^finanzen-.*\.(csv|json)$/);
		}
		expect((await downloadBackup(page)).suggestedFilename()).toMatch(/\.db\.verschluesselt$/);

		// while locked there is still no file
		await lockNow(page);
		for (const path of ['backup', 'export/buchungen.csv', 'export/daten.json']) {
			const answer = await page.request.get(`/einstellungen/${path}`, { maxRedirects: 0 });
			expect(answer.status()).toBe(303);
		}
	} finally {
		await setAppLock(page, 'Aus');
	}
});

test('app lock: Face ID unlocks without a tap', async ({ page, context, browserName }, info) => {
	test.skip(browserName !== 'chromium' || info.project.name !== 'desktop', 'virtual authenticator');
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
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
	await expect(toast(page)).toContainText('Face ID ist eingerichtet');

	await setAppLock(page, 'Sofort');
	try {
		await lockNow(page);
		await page.goto('/auswertungen');
		// the lock screen asks for Face ID by itself and goes back to the page
		await expect(page).toHaveURL('/auswertungen');
		await expect(page.getByRole('heading', { level: 1, name: 'Auswertungen' })).toBeVisible();
	} finally {
		await setAppLock(page, 'Aus');
		await page.getByTestId('passkeys').getByRole('button').first().click();
		await confirm(page, 'Passkey entfernen');
		await expect(toast(page)).toContainText('Passkey entfernt');
	}
});
