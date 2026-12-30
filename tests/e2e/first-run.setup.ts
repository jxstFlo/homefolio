import { expect, test as setup } from '@playwright/test';
import { AUTH_FILE } from '../../playwright.config.ts';
import {
	pick,
	pickerValue,
	setLanguage,
	setOpenPrivate,
	TEST_PASSWORD,
	toast,
	unlockWithPassword
} from './helpers.ts';

setup('first start: set a password in the browser', async ({ page }) => {
	// A brand-new installation sends every page to the setup.
	await page.goto('/');
	await expect(page).toHaveURL('/setup');
	// … in English. The other tests were written for the German app.
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await expect(page.getByRole('heading', { name: 'Welcome!' })).toBeVisible();
	setLanguage('de');
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Willkommen!' })).toBeVisible();

	await page.goto('/login');
	await expect(page).toHaveURL('/setup');

	// Typos are caught.
	await page.getByLabel('Passwort', { exact: true }).fill(TEST_PASSWORD);
	await page.getByLabel('Passwort wiederholen').fill(TEST_PASSWORD + 'x');
	await page.getByRole('button', { name: 'Passwort festlegen' }).click();
	await expect(page.getByRole('alert').first()).toHaveText(
		'Die beiden Passwörter stimmen nicht überein.'
	);

	await page.getByLabel('Passwort', { exact: true }).fill(TEST_PASSWORD);
	await page.getByLabel('Passwort wiederholen').fill(TEST_PASSWORD);
	await page.getByRole('button', { name: 'Passwort festlegen' }).click();

	// Logged in right away; step 2 asks for the first bank and account.
	await expect(page).toHaveURL('/erststart');
	await page.getByLabel('Bank', { exact: true }).fill('Musterbank');
	await page.getByLabel('Konto', { exact: true }).fill('Girokonto');
	await page.getByLabel('Aktueller Kontostand').fill('abc');
	await page.getByRole('button', { name: 'Konto anlegen' }).click();
	await expect(page.getByRole('alert').first()).toContainText('Bitte einen Betrag eingeben');
	await page.getByLabel('Aktueller Kontostand').fill('1.250,00');
	await page.getByRole('button', { name: 'Konto anlegen' }).click();

	await expect(page).toHaveURL('/');
	await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible();
	await expect(page.getByTestId('net-worth')).toHaveText(/^1\.250,00\s€$/);

	// The app lock (Face ID) is on from the start. The other tests switch between pages with full
	// page loads all the time, so they run with it off; app-lock.spec.ts switches it on.
	await page.goto('/einstellungen');
	// opening a page later than 20 s after signing in counts as opening the app: locked
	if (new URL(page.url()).pathname === '/sperre') await unlockWithPassword(page);
	await expect(pickerValue(page, 'Sperren')).toContainText('Sofort');
	await pick(page, 'Sperren', 'Aus');
	await expect(toast(page)).toContainText('Gespeichert');
	// The same goes for opening in privacy mode; open-private.spec.ts switches that on.
	await expect(page.getByRole('switch', { name: 'Im Privatmodus öffnen' })).toBeChecked();
	await setOpenPrivate(page, false);

	// Step 2 is only offered while there is no account.
	await page.goto('/erststart');
	await expect(page).toHaveURL('/');

	// The setup cannot be repeated.
	await page.goto('/setup');
	await expect(page).toHaveURL('/');

	await page.context().storageState({ path: AUTH_FILE });
});
