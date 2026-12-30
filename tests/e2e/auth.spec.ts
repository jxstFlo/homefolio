import { expect, test } from './test.ts';
import { TEST_PASSWORD } from './helpers.ts';

test.describe('login and logout', () => {
	// These tests start logged out.
	test.use({ storageState: { cookies: [], origins: [] } });

	test('pages are only reachable after login', async ({ page, request }) => {
		await page.goto('/');
		await expect(page).toHaveURL('/login');

		await page.goto('/einstellungen');
		await expect(page).toHaveURL('/login?redirectTo=%2Feinstellungen');

		const api = await request.get('/api/transactions');
		expect(api.status()).toBe(401);
	});

	test('wrong password is rejected, correct password logs in, logout works', async ({ page }) => {
		await page.goto('/einstellungen');

		await page.getByLabel('Passwort').fill('falsches-passwort');
		await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
		await expect(page.getByRole('alert').first()).toHaveText('Das Passwort stimmt nicht.');

		await page.getByLabel('Passwort').fill(TEST_PASSWORD);
		await page.getByRole('button', { name: 'Anmelden', exact: true }).click();

		// Back where the user wanted to go.
		await expect(page).toHaveURL('/einstellungen');
		await expect(page.getByRole('heading', { name: 'Einstellungen' })).toBeVisible();

		// The session cookie is not readable by scripts and lasts 90 days.
		const cookie = (await page.context().cookies()).find((c) => c.name === 'finanzen_session');
		expect(cookie?.httpOnly).toBe(true);
		expect(cookie?.sameSite).toBe('Lax');
		const days = ((cookie?.expires ?? 0) * 1000 - Date.now()) / (24 * 60 * 60 * 1000);
		expect(days).toBeGreaterThan(89);
		expect(days).toBeLessThanOrEqual(90);

		await page
			.getByRole('region', { name: 'Anmeldung' })
			.getByRole('button', { name: 'Abmelden', exact: true })
			.click();
		await expect(page).toHaveURL('/login');

		await page.goto('/');
		await expect(page).toHaveURL('/login');
	});
});

test('health check and app manifest are public', async ({ request }) => {
	const health = await request.get('/healthz');
	expect(health.status()).toBe(200);
	expect(await health.text()).toBe('ok');

	const manifest = await request.get('/icons/glas/manifest.webmanifest');
	expect(manifest.status()).toBe(200);
	expect((await manifest.json()).display).toBe('standalone');

	expect((await request.get('/icons/glas/apple-touch-icon.png')).status()).toBe(200);
});
