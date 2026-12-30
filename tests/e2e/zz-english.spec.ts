import { type Page, type TestInfo } from '@playwright/test';
import { expect, test } from './test.ts';
import {
	chooseOption,
	hasHorizontalOverflow,
	pick,
	setLanguage,
	TEST_PASSWORD,
	toast
} from './helpers.ts';

// The main tasks once more in English. German is covered by all the other files.
// Named "zz-" so it runs late, as it adds accounts and trades, but before the test that restores a
// backup, which ends the login.

test.beforeEach(() => setLanguage('en'));
test.afterEach(() => setLanguage('de'));

const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).last().click();

/** A repeated test finds what the first attempt has left behind, so it needs names of its own. */
const attempt = (info: TestInfo) => `${info.project.name} ${info.repeatEachIndex}-${info.retry}`;

/** On the phone the keypad opens a moment after the focus: closeDock() would come too early. */
async function fillAmount(page: Page, amount: string) {
	await page.getByLabel('Amount').fill(amount);
	if (test.info().project.name === 'mobile')
		await expect(page.getByRole('button', { name: 'Close input' })).toBeVisible();
}

/** The big keypad covers the rows of the booking form. */
async function closeDock(page: Page) {
	const close = page.getByRole('button', { name: 'Close input' });
	if (await close.isVisible()) await close.click();
	await expect(close).toHaveCount(0);
}

async function tile(page: Page, label: string, tiles: string, name: string) {
	await closeDock(page);
	await page.getByLabel(label, { exact: true }).last().click();
	await page.getByTestId(tiles).getByRole('button', { name, exact: true }).click();
	await expect(page.getByTestId(tiles)).toHaveCount(0);
}

async function tapMenu(page: Page, action: string) {
	await page.getByTestId('menu').last().click();
	await page.getByTestId('action-sheet').last().getByRole('button', { name: action }).click();
}

test.describe('signed out', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('English: sign in with a wrong and the right password', async ({ page }) => {
		await page.goto('/konten');
		await expect(page).toHaveURL(/\/login/);
		await page.locator('input[type=password]').fill('wrong-password');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('alert').first()).toContainText('password');
		await page.locator('input[type=password]').fill(TEST_PASSWORD);
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL('/konten');
		await expect(page.getByRole('heading', { level: 1, name: 'Accounts' })).toBeVisible();
	});
});

test('English: enter, change and delete a transaction', async ({ page }, info) => {
	const payee = `Corner shop ${attempt(info)}`;
	await page.goto('/buchungen/neu');
	await fillAmount(page, '12.50');
	await tile(page, 'Category', 'category-tiles', 'Groceries');
	await page.getByLabel('Payee').fill(payee);
	await save(page);
	await expect(page).toHaveURL('/buchungen');
	await expect(toast(page)).toContainText('Transaction saved');
	const row = page.getByRole('link', { name: new RegExp(payee) });
	await expect(row).toContainText('Groceries · Girokonto');
	await expect(row).toContainText('-€12.50');

	await row.click();
	await expect(page.getByLabel('Amount')).toHaveValue('12.50');
	// the comma one is used to never turns 13,75 into 1375
	await fillAmount(page, '13,75');
	await closeDock(page);
	await save(page);
	await expect(row).toContainText('-€13.75');

	await row.click();
	await tapMenu(page, 'Delete transaction');
	await page.getByTestId('action-sheet').last().getByRole('button', { name: 'Delete' }).click();
	await expect(row).toHaveCount(0);
});

test('English: account and transfer', async ({ page }, info) => {
	const account = `Holiday fund ${attempt(info)}`;
	await page.goto('/konten/neu');
	await page.getByLabel('Name', { exact: true }).fill(account);
	await pick(page, 'Account type', 'Instant-access savings');
	await page.getByLabel('Opening balance').fill('1,000.00');
	await page.getByRole('button', { name: 'Add account', exact: true }).click();
	await expect(page).toHaveURL('/konten');
	await expect(page.getByRole('link', { name: new RegExp(account) })).toContainText('€1,000.00');

	await page.goto('/buchungen/neu');
	await page.getByRole('button', { name: 'Transfer', exact: true }).click();
	await fillAmount(page, '200');
	await tile(page, 'From account', 'account-tiles', 'Girokonto');
	await tile(page, 'To account', 'account-tiles', account);
	await save(page);
	await expect(page.getByText(`Girokonto → ${account}`).first()).toBeVisible();
	await page.goto('/konten');
	await expect(page.getByRole('link', { name: new RegExp(account) })).toContainText('€1,200.00');
});

test('English: budget and standing order', async ({ page }, info) => {
	const category = `Garden ${attempt(info)}`;
	await page.goto('/kategorien/neu');
	await page.getByLabel('Name').fill(category);
	await save(page);
	await expect(page).toHaveURL('/kategorien');

	await page.goto('/budgets/neu');
	await pick(page, 'Category', category);
	await page.getByLabel('Amount per month').fill('100');
	await page.getByRole('button', { name: 'Add budget' }).last().click();
	const budget = page.getByTestId('budget-row').filter({ hasText: category });
	await expect(budget).toContainText('0.00 of €100.00');

	const order = `Seeds ${attempt(info)}`;
	await page.goto('/dauerauftraege/neu');
	await page.getByLabel('Name').fill(order);
	await page.getByLabel('Amount', { exact: true }).fill('29.90');
	await pick(page, 'Category', category);
	await save(page);
	await expect(page).toHaveURL('/dauerauftraege');
	await expect(page.getByRole('link', { name: new RegExp(order) })).toContainText('monthly');

	// due today, so it is booked and counts in the budget
	await page.goto('/budgets');
	await expect(budget).toContainText('29.90 of €100.00');
	await expect(budget).toContainText('€70.10 left');
});

test('English: a purchase in the portfolio, an unclear number is asked back', async ({
	page
}, info) => {
	const depot = `Broker ${attempt(info)}`;
	const etf = `World ETF ${attempt(info)}`;
	await page.goto('/konten/neu');
	await page.getByLabel('Name', { exact: true }).fill(depot);
	await pick(page, 'Account type', 'Portfolio');
	await page.getByRole('button', { name: 'Add account', exact: true }).click();
	await expect(page).toHaveURL('/konten');

	await page.goto('/depot/wertpapiere/neu');
	await page.getByLabel('Name', { exact: true }).fill(etf);
	await page.getByLabel('Fetch prices automatically every day', { exact: true }).uncheck();
	await page.getByRole('button', { name: 'Add security', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: etf })).toBeVisible();

	await page.goto('/depot/transaktionen/neu');
	await pick(page, 'Portfolio', depot);
	await pick(page, 'Security', etf);
	const units = page.getByLabel('Units', { exact: true });
	await units.fill('1.234');
	await page.getByLabel('Price in €', { exact: true }).fill('100');
	await expect(page.getByTestId('trade-preview')).toHaveText(/Gives €123\.40/);
	await units.fill('1,234');
	await save(page);
	await expect(page.getByRole('alert').first()).toContainText('Do you mean 1234 or 1.234?');
	await units.fill('1.234');
	await save(page);
	await expect(page).toHaveURL('/depot/transaktionen');
	const trade = page.getByTestId('trade-list').getByRole('link', { name: new RegExp(etf) });
	await expect(trade).toContainText('1.234 units × €100.00');
});

test('switch the language in the settings, there and back', async ({ page }) => {
	const html = page.locator('html');
	await page.goto('/einstellungen');
	await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
	await page.locator('[data-picker="Language"]').click();
	await chooseOption(page, 'Language', 'Deutsch');
	await expect(html).toHaveAttribute('lang', 'de');
	await expect(page.getByRole('heading', { level: 1, name: 'Einstellungen' })).toBeVisible();
	await page.goto('/buchungen');
	await expect(page.getByRole('heading', { level: 1, name: 'Buchungen' })).toBeVisible();

	await page.goto('/einstellungen');
	await page.locator('[data-picker="Sprache"]').click();
	await chooseOption(page, 'Sprache', 'English');
	await expect(html).toHaveAttribute('lang', 'en');
	await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
});

test('English: no page is wider than the screen', async ({ page }) => {
	for (const url of [
		...['/', '/buchungen', '/konten', '/budgets', '/dauerauftraege', '/auswertungen', '/mehr'],
		...['/depot', '/depot/analyse', '/depot/durchschau', '/depot/rebalancing', '/vermoegen'],
		...['/steuern', '/steuern/angaben', '/steuern/vorabpauschale', '/einstellungen']
	]) {
		await page.goto(url);
		expect(await hasHorizontalOverflow(page), url).toBe(false);
	}
});
