import type { Locator, Page } from '@playwright/test';
import { expect, test } from './test.ts';
import {
	appReady,
	confirm,
	readableAmounts,
	revealWithPassword,
	setAppLock,
	setOpenPrivate,
	toast
} from './helpers.ts';

// "Im Privatmodus öffnen" is on for everybody; the other tests run with it off (first-run.setup.ts).

const html = (page: Page) => page.locator('html');
const eye = (page: Page) => page.getByTestId('privacy-toggle');

function setVisibility(page: Page, state: 'hidden' | 'visible') {
	return page.evaluate((value) => {
		Object.defineProperty(document, 'visibilityState', { value, configurable: true });
		document.dispatchEvent(new Event('visibilitychange'));
	}, state);
}

async function closeSheet(sheet: Locator) {
	await expect(sheet).toBeVisible();
	await sheet.page().waitForTimeout(400); // a click while it still slides in can get lost
	await sheet.getByRole('button', { name: 'Schließen' }).last().click();
	await expect(sheet).toHaveCount(0);
}

test('opens in privacy mode; showing the amounts takes the password', async ({ page }) => {
	await setOpenPrivate(page, true);
	try {
		await page.goto('/konten');
		await expect(html(page)).toHaveAttribute('data-privacy', 'on');
		expect(await readableAmounts(page)).toEqual([]);

		// closing the question or a wrong password shows nothing
		await eye(page).click();
		const sheet = page.getByTestId('reveal-sheet');
		await expect(sheet).toContainText('Beträge anzeigen');
		await closeSheet(sheet);
		await expect(html(page)).toHaveAttribute('data-privacy', 'on');
		await eye(page).click();
		await revealWithPassword(page, 'falsch-falsch');
		await expect(sheet.getByRole('alert')).toContainText('Das Passwort stimmt nicht.');
		await expect(html(page)).toHaveAttribute('data-privacy', 'on');

		await revealWithPassword(page);
		await expect(sheet).toHaveCount(0);
		await expect(html(page)).toHaveAttribute('data-privacy', 'off');
		await expect(page).toHaveURL('/konten');
		expect(await readableAmounts(page)).not.toEqual([]);

		// they stay visible while using the app, hiding needs no question
		await page.getByRole('link', { name: 'Buchungen' }).locator('visible=true').first().click();
		await expect(page).toHaveURL('/buchungen');
		await expect(html(page)).toHaveAttribute('data-privacy', 'off');
		await page.getByRole('link', { name: 'Übersicht' }).locator('visible=true').first().click();
		await eye(page).click();
		await expect(html(page)).toHaveAttribute('data-privacy', 'on');
		await eye(page).click();
		await revealWithPassword(page);
		await expect(html(page)).toHaveAttribute('data-privacy', 'off');

		// back from another app, and opened anew: hidden again
		await setVisibility(page, 'hidden');
		await expect(html(page)).toHaveAttribute('data-privacy', 'on');
		await setVisibility(page, 'visible');
		await eye(page).click();
		await revealWithPassword(page);
		await expect(html(page)).toHaveAttribute('data-privacy', 'off');
		await page.reload();
		await expect(html(page)).toHaveAttribute('data-privacy', 'on');
	} finally {
		await setOpenPrivate(page, false);
	}
});

test('back from another app: hidden again, also while the app lock still waits', async ({
	page
}) => {
	await setOpenPrivate(page, true);
	await setAppLock(page, 'Nach 5 Minuten');
	try {
		await page.goto('/konten');
		await eye(page).click();
		await revealWithPassword(page);
		await expect(html(page)).toHaveAttribute('data-privacy', 'off');
		await setVisibility(page, 'hidden');
		await setVisibility(page, 'visible');
		await expect(html(page)).not.toHaveAttribute('data-covered', '1');
		await expect(page).toHaveURL('/konten'); // not locked yet
		await expect(html(page)).toHaveAttribute('data-privacy', 'on');
	} finally {
		await setAppLock(page, 'Aus');
		await setOpenPrivate(page, false);
	}
});

test('switching it off asks first; afterwards the eye works without a question', async ({
	page
}) => {
	await setOpenPrivate(page, true);
	await page.reload();
	await appReady(page);
	const toggle = page.getByRole('switch', { name: 'Im Privatmodus öffnen' });
	await toggle.click();
	const sheet = page.getByTestId('reveal-sheet');
	await closeSheet(sheet);
	await expect(toggle).toBeChecked();
	await page.reload();
	await expect(toggle).toBeChecked();

	await setOpenPrivate(page, false);
	await page.goto('/');
	await expect(html(page)).toHaveAttribute('data-privacy', 'off');
	await eye(page).click();
	await expect(html(page)).toHaveAttribute('data-privacy', 'on');
	await eye(page).click();
	await expect(html(page)).toHaveAttribute('data-privacy', 'off');
	await expect(sheet).toHaveCount(0);
});

test('with Face ID one tap on the eye is enough', async ({ page, context, browserName }, info) => {
	test.skip(browserName !== 'chromium' || info.project.name !== 'desktop', 'virtual authenticator');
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
	await setOpenPrivate(page, true);
	await page.getByRole('button', { name: 'Face ID einrichten' }).click();
	await expect(toast(page)).toContainText('Face ID ist eingerichtet');
	try {
		await page.goto('/');
		await expect(html(page)).toHaveAttribute('data-privacy', 'on');
		await eye(page).click();
		await expect(html(page)).toHaveAttribute('data-privacy', 'off');
		await expect(page.getByTestId('reveal-sheet')).toHaveCount(0);

		// not recognised: still hidden, with the password as a way out
		await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
		await page.reload();
		await eye(page).click();
		await expect(page.getByTestId('reveal-sheet')).toBeVisible();
		await expect(html(page)).toHaveAttribute('data-privacy', 'on');
		await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
		await page.getByRole('button', { name: 'Mit Face ID anzeigen' }).click();
		await expect(html(page)).toHaveAttribute('data-privacy', 'off');
	} finally {
		await page.goto('/einstellungen');
		await page.getByTestId('passkeys').getByRole('button').first().click();
		await confirm(page, 'Passkey entfernen');
		await expect(toast(page)).toContainText('Passkey entfernt');
		await setOpenPrivate(page, false);
	}
});
