import { type Page } from '@playwright/test';
import { addDays, formatDate, toIsoDate } from '../../src/lib/dates.ts';
import { chooseAccount, closeDock, confirm, menu, pick, save, uxAudit } from './helpers.ts';
import { expect, test } from './test.ts';

// "zz-": before the test that restores a backup, which ends the login.

const later = addDays(toIsoDate(), 3);

async function book(page: Page, account: string, amount: string, payee: string, date?: string) {
	await page.goto('/buchungen/neu');
	await page.getByLabel('Betrag', { exact: true }).fill(amount);
	await chooseAccount(page, 'Konto', account);
	await closeDock(page);
	await page.getByLabel('Empfänger').fill(payee);
	if (date) await page.getByLabel('Datum').fill(date);
	await save(page);
	await expect(page).toHaveURL(/\/buchungen(\?|$)/);
}

test('each day shows what is available, also the days to come', async ({ page }, info) => {
	const account = `Alltag ${info.project.name}`;
	const payee = (name: string) => `${name} ${info.project.name}`;
	await page.goto('/konten/neu');
	await page.getByLabel('Name', { exact: true }).fill(account);
	await page.getByLabel('Startsaldo').fill('1.000,00');
	await page.getByLabel('Startdatum').fill('2026-01-01');
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page).toHaveURL('/konten');

	await book(page, account, '100', payee('Markt'));
	await book(page, account, '50', payee('Gartencenter'), later);
	await page.goto('/dauerauftraege/neu');
	await page.getByLabel('Name', { exact: true }).fill(payee('Verein'));
	await page.getByLabel('Betrag', { exact: true }).fill('20');
	await pick(page, 'Konto', account);
	await page.getByLabel('Erste Buchung ab').fill(later);
	await save(page);
	await expect(page).toHaveURL('/dauerauftraege');

	// the overview shows what has happened, not what is still to come
	await page.goto('/');
	const recent = page.getByRole('region', { name: 'Zuletzt' });
	await expect(recent).toContainText(payee('Markt'));
	await expect(recent).not.toContainText(payee('Gartencenter'));

	// page of the account: 1.000 − 100 = 900 €; in three days − 50 − 20 = 830 €
	await page.goto('/konten');
	await page.getByRole('link', { name: new RegExp(account) }).click();
	await expect(page.getByTestId('account-balance')).toContainText('900,00');
	await expect(page.getByTestId('day-available')).toHaveText('900,00 €');
	await expect(page.getByText(payee('Gartencenter'))).toHaveCount(0);
	const toggle = page.getByTestId('upcoming-toggle').getByRole('button');
	await toggle.click();
	const upcoming = page.getByTestId('upcoming-list');
	await expect(upcoming).toContainText(payee('Gartencenter'));
	await expect(upcoming.getByTestId('planned-row').last()).toContainText(payee('Verein'));
	await expect(upcoming.getByTestId('day-available').last()).toHaveText('830,00 €');
	// the later days stand above, today stays in sight
	await expect(toggle).toBeInViewport();
	await expect(upcoming.getByTestId('planned-row').last()).toBeInViewport();
	expect(await uxAudit(page)).toMatchObject({ smallTargets: [], sideways: false, tables: 0 });

	const id = new URL(page.url()).pathname.split('/').at(-1)!;
	await page.goto(`/buchungen?konto=${id}`);
	await expect(page.getByTestId('day-available')).toHaveText('900,00 €');
	await page.getByTestId('upcoming-toggle').getByRole('button').click();
	await expect(page.getByTestId('day-available').first()).toBeVisible();
	await expect(page.getByTestId('upcoming-list')).toContainText(formatDate(later));

	// a search shows bookings only, also later ones, and no amount of the day
	await page.goto(`/buchungen?q=${encodeURIComponent(payee('Gartencenter'))}`);
	await expect(page.getByTestId('transaction-list').getByRole('link')).toHaveCount(1);
	await expect(page.getByTestId('day-available')).toHaveCount(0);
	await expect(page.getByTestId('upcoming-toggle')).toHaveCount(0);

	// tidy up, the database is shared
	await page.goto('/dauerauftraege');
	await page.getByRole('link', { name: new RegExp(payee('Verein')) }).click();
	await menu(page, 'Löschen');
	await confirm(page, 'Löschen');
});
