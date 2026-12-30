import { expect, test } from './test.ts';
import { chooseCategory, closeDock, setAppLock, toast, unlockWithPassword } from './helpers.ts';
import type { Page, TestInfo } from '@playwright/test';

// What the user typed must survive: a server that cannot be reached (VPN off, restart),
// a slow connection and the app lock.

/** The device has internet, but the server does not answer (`navigator.onLine` stays true). */
async function serverGone(page: Page): Promise<() => Promise<void>> {
	const gone = (url: URL) =>
		url.pathname.startsWith('/buchungen') || url.pathname.startsWith('/api');
	await page.route(gone, (route) => route.abort('connectionrefused'));
	return () => page.unroute(gone);
}

async function openBooking(page: Page) {
	await page.goto('/buchungen');
	await page.locator('a[href="/buchungen/neu"]:visible').last().click();
	const sheet = page.getByTestId('form-sheet');
	await expect(sheet.getByLabel('Betrag', { exact: true })).toBeVisible();
	return sheet;
}

/** Also differs between a first try and its repetition. */
const unique = (info: TestInfo) => `${info.project.name}-${info.retry}${info.repeatEachIndex}`;

const rows = (page: Page, payee: string) => page.getByRole('link', { name: new RegExp(payee) });

test('server unreachable: a new booking waits on the device and is sent later', async ({
	page
}, info) => {
	const payee = `Unerreichbar ${unique(info)}`;
	const sheet = await openBooking(page);
	await sheet.getByLabel('Betrag', { exact: true }).fill('4,20');
	await chooseCategory(page, 'Freizeit');
	await sheet.getByLabel('Empfänger').fill(payee);
	const back = await serverGone(page);
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();

	await expect(toast(page)).toContainText('Server nicht erreichbar');
	await expect(sheet).toHaveCount(0);
	await expect(page.getByTestId('outbox')).toContainText(payee);
	await expect(page.getByRole('heading', { level: 1, name: 'Buchungen' })).toBeVisible();

	await back();
	await page.getByRole('button', { name: 'Jetzt senden' }).click();
	await expect(page.getByTestId('outbox')).toHaveCount(0);
	await expect(rows(page, payee)).toHaveCount(1);
	await expect(rows(page, payee)).toContainText('-4,20');
	await expect(rows(page, payee)).toContainText('Freizeit');
});

test('server unreachable: a changed booking stays open with the new text', async ({
	page
}, info) => {
	const payee = `Änderung ${unique(info)}`;
	const sheet = await openBooking(page);
	await sheet.getByLabel('Betrag', { exact: true }).fill('5');
	await closeDock(page);
	await sheet.getByLabel('Empfänger').fill(payee);
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(rows(page, payee)).toHaveCount(1);

	await rows(page, payee).click();
	await sheet.getByLabel('Empfänger').fill(`${payee} neu`);
	const back = await serverGone(page);
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(toast(page)).toContainText('Server nicht erreichbar');
	await expect(sheet.getByLabel('Empfänger')).toBeVisible();
	await expect(sheet.getByLabel('Empfänger')).toHaveValue(`${payee} neu`);

	await back();
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(sheet).toHaveCount(0);
	await expect(rows(page, `${payee} neu`)).toHaveCount(1);
});

test('server unreachable: a split booking stays open, because it cannot wait', async ({ page }) => {
	const sheet = await openBooking(page);
	await sheet.getByLabel('Betrag', { exact: true }).fill('10');
	await closeDock(page);
	await sheet.getByLabel('Empfänger').fill('Geteilt');
	await sheet.getByRole('button', { name: 'Auf mehrere Kategorien aufteilen' }).click();
	await serverGone(page);
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(toast(page)).toContainText('nur mit Verbindung');
	await expect(sheet.getByLabel('Empfänger')).toBeVisible();
	await expect(sheet.getByLabel('Empfänger')).toHaveValue('Geteilt');
});

test('"Weiter" on a slow connection keeps what is typed for the next booking', async ({
	page
}, info) => {
	const first = `Erste ${unique(info)}`;
	const second = `Zweite ${unique(info)}`;
	const sheet = await openBooking(page);
	let answer = () => {};
	const waiting = new Promise<void>((resolve) => (answer = resolve));
	await page.route(
		(url) => url.pathname === '/buchungen/neu',
		async (route) => {
			if (route.request().method() === 'POST') await waiting;
			await route.continue();
		}
	);
	await sheet.getByLabel('Betrag', { exact: true }).fill('1,11');
	await closeDock(page);
	await sheet.getByLabel('Empfänger').fill(first);
	await sheet.getByRole('button', { name: 'Weiter', exact: true }).click();
	// ready for the next one at once
	await expect(sheet.getByLabel('Empfänger')).toHaveValue('');
	await sheet.getByLabel('Betrag', { exact: true }).fill('2,22');
	await closeDock(page);
	await sheet.getByLabel('Empfänger').fill(second);
	answer();
	await expect(toast(page)).toContainText('die nächste Buchung kann kommen');
	await expect(sheet.getByLabel('Empfänger')).toHaveValue(second);
	await expect(sheet.getByLabel('Betrag', { exact: true })).toHaveValue('2,22');
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(rows(page, first)).toContainText('-1,11');
	await expect(rows(page, second)).toContainText('-2,22');
});

test('"Weiter" twice in a row books once and shows no error', async ({ page }, info) => {
	const payee = `Doppelt ${unique(info)}`;
	const sheet = await openBooking(page);
	await sheet.getByLabel('Betrag', { exact: true }).fill('3,33');
	await closeDock(page);
	await sheet.getByLabel('Empfänger').fill(payee);
	await sheet.getByRole('button', { name: 'Weiter', exact: true }).dblclick();
	await expect(toast(page)).toContainText('die nächste Buchung kann kommen');
	await expect(sheet.getByRole('alert')).toHaveCount(0);
	await page.goto(`/buchungen?q=${encodeURIComponent(payee)}`);
	await expect(rows(page, payee)).toHaveCount(1);
});

test('connection lost right after "Weiter": the form stays open, the list catches up', async ({
	page
}, info) => {
	const first = `Danach ${unique(info)}`;
	const sheet = await openBooking(page);
	await sheet.getByLabel('Betrag', { exact: true }).fill('4,44');
	await closeDock(page);
	await sheet.getByLabel('Empfänger').fill(first);
	// the booking still gets through, loading data does not
	const data = (url: URL) => url.pathname.endsWith('__data.json');
	await page.route(data, (route) => route.abort('connectionrefused'));
	await sheet.getByRole('button', { name: 'Weiter', exact: true }).click();
	await expect(toast(page)).toContainText('die nächste Buchung kann kommen');
	await sheet.getByLabel('Empfänger').fill('Nächste');
	await page.waitForTimeout(1000); // a reload of the page would show by now
	await expect(sheet.getByLabel('Empfänger')).toHaveValue('Nächste');

	await page.unroute(data);
	await sheet.getByLabel('Empfänger').fill('');
	await page.goBack();
	await expect(sheet).toHaveCount(0);
	await expect(rows(page, first)).toHaveCount(1);
	await expect(rows(page, first)).toContainText('-4,44');
});

test('app lock: a started booking is still there after unlocking', async ({ page }) => {
	await setAppLock(page, 'Sofort');
	try {
		const sheet = await openBooking(page);
		await sheet.getByLabel('Betrag', { exact: true }).fill('12,34');
		await chooseCategory(page, 'Freizeit');
		await sheet.getByLabel('Empfänger').fill('Halb getippt');
		// over to the banking app and back
		const setVisibility = (state: 'hidden' | 'visible') =>
			page.evaluate((value) => {
				Object.defineProperty(document, 'visibilityState', { value, configurable: true });
				Object.defineProperty(document, 'hidden', {
					value: value === 'hidden',
					configurable: true
				});
				document.dispatchEvent(new Event('visibilitychange'));
			}, state);
		await setVisibility('hidden');
		await expect.poll(async () => (await page.request.get('/api/payees')).status()).toBe(423);
		await setVisibility('visible');
		await expect(page).toHaveURL(/\/sperre\?/);
		await expect(page.locator('body')).not.toContainText('Halb getippt');
		await unlockWithPassword(page);

		await expect(page).toHaveURL('/buchungen/neu');
		await expect(page.getByLabel('Betrag', { exact: true })).toHaveValue('12,34');
		await expect(page.getByLabel('Empfänger')).toHaveValue('Halb getippt');
		await expect(page.getByTestId('category-value')).toHaveText('Freizeit');
		// only once: the next new booking starts empty
		await page.goto('/buchungen/neu');
		await expect(page.getByLabel('Empfänger')).toHaveValue('');
	} finally {
		await setAppLock(page, 'Aus');
	}
});
