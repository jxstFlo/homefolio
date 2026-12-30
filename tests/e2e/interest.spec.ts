import type { Page } from '@playwright/test';
import { expect, test } from './test.ts';
import {
	confirm,
	menu,
	percentages,
	pick,
	readableAmounts,
	save,
	toast,
	uxAudit
} from './helpers.ts';

// Interest: a rate that changes during the month, promotional rates and the end of a Festgeld.
// All amounts are invented. The dates are relative to today, so amounts are only checked where
// they do not depend on the day.

const iso = (days: number) => {
	const [y, m, d] = new Date()
		.toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' })
		.split('-')
		.map(Number);
	return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const german = (date: string) => date.split('-').reverse().join('.');

async function newAccount(page: Page, type: string, name: string, fields: [string, string][]) {
	await page.goto('/konten/neu');
	await page.getByLabel('Name', { exact: true }).fill(name);
	await pick(page, 'Kontoart', type);
	await page.getByLabel('Startsaldo').fill('10.000,00');
	for (const [label, value] of fields) await page.getByLabel(label, { exact: true }).fill(value);
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page).toHaveURL('/konten');
	await page.getByRole('link', { name: new RegExp(name) }).click();
	await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

test('Tagesgeld: a new rate from a day on, a promotion with its end and a reminder', async ({
	page
}, info) => {
	const name = `Zinswechsel ${info.project.name}`;
	await newAccount(page, 'Tagesgeld', name, [
		['Startdatum', iso(-400)],
		['Zinssatz in % pro Jahr', '3,65'],
		['Gilt ab', iso(-400)]
	]);

	// the account form shows the rate and leads to the list instead of overwriting it
	await menu(page, 'Bearbeiten');
	const sheet = page.getByTestId('form-sheet');
	await expect(sheet.getByLabel('Zinssatz in % pro Jahr')).toHaveCount(0);
	await sheet.getByRole('link', { name: /Zinssatz/ }).click();
	await expect(page).toHaveURL(/\/konten\/[^/]+\/zinsen$/);
	await expect(page.getByRole('heading', { level: 1, name: 'Zinsen' })).toBeVisible();
	await expect(page.getByTestId('form-sheet')).toHaveCount(0);
	const rates = page.getByTestId('interest-rates').getByRole('listitem');
	const segments = page.getByTestId('interest-segments').getByRole('listitem');
	await expect(rates).toHaveCount(1);
	await expect(segments).toHaveCount(1);

	// from tomorrow on another rate – the same day twice is refused
	await page.getByRole('button', { name: 'Neuer Zinssatz' }).click();
	await sheet.getByLabel('Zinssatz pro Jahr').fill('abc');
	await save(page);
	await expect(sheet.getByRole('alert').first()).toContainText('Zinssatz');
	await sheet.getByLabel('Zinssatz pro Jahr').fill('1,25');
	await sheet.getByLabel('Gilt ab').fill(iso(-400));
	await save(page);
	await expect(sheet.getByRole('alert').first()).toContainText('schon einen Zinssatz');
	await sheet.getByLabel('Gilt ab').fill(iso(1));
	await save(page);
	await expect(sheet).toHaveCount(0);
	await expect(rates).toHaveCount(2);
	await expect(rates.nth(0)).toContainText(/1,25\s%.*geplant/);
	await expect(rates.nth(1)).toContainText(/3,65\s%.*gilt jetzt/);

	// promotion: the normal rate after it is known, so it is only shown
	await page.getByRole('button', { name: 'Neuer Zinssatz' }).click();
	await sheet.getByRole('button', { name: 'Aktionszins' }).click();
	await sheet.getByLabel('Zinssatz pro Jahr').fill('4');
	await save(page);
	await expect(sheet.getByRole('alert').first()).toContainText('Ende');
	await sheet.getByLabel('Gilt bis').fill(iso(20));
	await expect(sheet.getByText(/Danach gelten wieder 1,25\s%/)).toBeVisible();
	await expect(sheet.getByLabel('Zinssatz danach')).toHaveCount(0);
	await save(page);
	await expect(rates).toHaveCount(3);
	await expect(page.getByTestId('interest-rates')).toContainText('4,00 % Aktionszins');
	if (info.project.name === 'mobile') {
		const audit = await uxAudit(page);
		expect(audit.smallTargets).toEqual([]);
		expect(audit.smallestFont).toBeGreaterThanOrEqual(13);
		expect(audit.sideways).toBe(false);
	}

	// account: today's rate and what comes next
	await page.goBack();
	await expect(page.getByTestId('interest-rate')).toContainText(/4,00\s% p\. a\./);
	await expect(page.getByTestId('interest-rate')).toContainText(`ab ${german(iso(21))}`);

	// the overview reminds of the end
	await page.goto('/');
	await page.getByRole('link', { name: 'Übersicht' }).first().click();
	await expect(page.getByText(`${name}: Aktionszins endet`)).toBeVisible();

	// delete a rate
	await page.getByText(`${name}: Aktionszins endet`).click();
	await rates.filter({ hasText: 'Aktionszins' }).getByRole('link').click();
	await menu(page, 'Zinssatz löschen');
	await confirm(page, 'Löschen');
	await expect(rates).toHaveCount(2);
});

test('a promotion as the first rate asks what applies afterwards', async ({ page }, info) => {
	await newAccount(page, 'Tagesgeld', `Neukundenzins ${info.project.name}`, []);
	await page.getByTestId('interest-rate').getByRole('link').click();
	await page.getByRole('button', { name: 'Zinssatz eintragen' }).click();
	const sheet = page.getByTestId('form-sheet');
	await sheet.getByRole('button', { name: 'Aktionszins' }).click();
	await sheet.getByLabel('Zinssatz pro Jahr').fill('3,5');
	await sheet.getByLabel('Gilt bis').fill(iso(90));
	await save(page);
	await expect(sheet.getByRole('alert').first()).toContainText('danach');
	await sheet.getByLabel('Zinssatz danach').fill('1');
	await save(page);
	await expect(page.getByTestId('interest-rates').getByRole('listitem')).toHaveCount(2);
});

test('Festgeld: end of the term, and booked interest only changes after a yes', async ({
	page
}, info) => {
	const name = `Festgeld-Ende ${info.project.name}`;
	await newAccount(page, 'Festgeld', name, [
		['Startdatum', iso(-100)],
		['Endet am', iso(-200)],
		['Zinssatz in % pro Jahr', '3'],
		['Gilt ab', iso(-100)]
	]).catch(() => undefined);
	await expect(page.getByRole('alert').first()).toContainText('nach dem Startdatum');
	await page.getByLabel('Endet am', { exact: true }).fill(iso(10));
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page).toHaveURL('/konten');
	await page.getByRole('link', { name: new RegExp(name) }).click();
	// 110 days at 3 % on 10.000 €: about 90 €
	await expect(page.getByTestId('maturity')).toContainText(/Betrag am Ende.*10\.090,\d\d\s€/);

	// the term ends today: the interest is booked at once
	await menu(page, 'Bearbeiten');
	const sheet = page.getByTestId('form-sheet');
	await sheet.getByLabel('Endet am').fill(iso(0));
	await save(page);
	await expect(page.getByTestId('maturity')).toContainText(/Laufzeit beendet.*10\.082,\d\d\s€/);

	// another rate for the paid time: the app asks and keeps the booking unless told otherwise
	await page.getByTestId('interest-rate').getByRole('link').click();
	await page.getByTestId('interest-rates').getByRole('link').first().click();
	await sheet.getByLabel('Zinssatz pro Jahr').fill('6');
	await save(page);
	const paid = sheet.getByTestId('paid-interest');
	await expect(paid).toContainText(/gebucht 82,\d\d\s€/);
	await expect(paid).toContainText(/neu\s164,\d\d\s€/);
	// privacy mode hides both amounts
	const setPrivacy = (value: 'on' | 'off') =>
		page.evaluate((state) => (document.documentElement.dataset.privacy = state), value);
	await setPrivacy('on');
	for (const amount of [/82,\d\d\s€/, /164,\d\d\s€/])
		await expect(paid.getByText(amount).last()).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
	expect(await readableAmounts(page)).toEqual([]);
	// the interest rates on the page behind it stay readable
	const rates = await percentages(page);
	expect(rates.hidden).toEqual([]);
	expect(rates.readable.join(' ')).toMatch(/\d,\d\d\s%/);
	await setPrivacy('off');
	// the question stays readable above the list, also when it wraps
	// (measured in one go, the sheet may still be scrolling to the question)
	const overlap = await sheet.evaluate(
		(element) =>
			element.querySelector('[role="alert"]')!.getBoundingClientRect().bottom -
			element.querySelector('[data-testid="paid-interest"]')!.getBoundingClientRect().top
	);
	expect(overlap).toBeLessThanOrEqual(0);
	await paid.getByRole('button', { name: 'Anpassen' }).click();
	await save(page);
	await expect(sheet).toHaveCount(0);
	await expect(toast(page)).toContainText('Gespeichert');
	await page.goBack();
	await expect(page.getByTestId('account-balance')).toContainText(/10\.164,\d\d/);
});
