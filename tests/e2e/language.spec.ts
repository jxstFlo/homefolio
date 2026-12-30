import { expect, test } from './test.ts';
import { confirm, menu, setLanguage } from './helpers.ts';

// What happens around a change of the language. The main tasks in English: zz-english.spec.ts.

test.afterEach(() => setLanguage('de'));

test('English: calculator, amounts and dates; a form keeps the meaning of its numbers', async ({
	page
}, info) => {
	const mobile = info.project.name === 'mobile';
	const payee = `Bakery ${info.project.name}`;
	const html = page.locator('html');
	setLanguage('en');

	await page.goto('/buchungen/neu');
	await expect(html).toHaveAttribute('lang', 'en');
	if (mobile) {
		for (const key of ['1', '2', '3', '4', 'Decimal point', '5', '0'])
			await page.getByRole('button', { name: key, exact: true }).click();
	} else {
		await page.getByLabel('Amount').fill('1,234.50');
	}
	await page.getByLabel('Payee').fill(payee);
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page).toHaveURL('/buchungen');
	await expect(page.getByTestId('toast')).toContainText('Transaction saved');
	const row = page.getByRole('link', { name: new RegExp(payee) });
	await expect(row).toContainText('-€1,234.50');
	await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
	const navigation = page.getByRole('navigation', { name: 'Main navigation' });
	await expect(navigation.getByRole('link', { name: 'Transactions' })).toBeVisible();

	// The form is open in English while another device switches to German: the server still reads
	// it in English, and the page then starts anew in German.
	await row.click();
	await expect(page.getByLabel('Amount')).toHaveValue('1,234.50');
	setLanguage('de');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(html).toHaveAttribute('lang', 'de');
	await expect(row).toContainText('-1.234,50 €');
	await expect(page.getByRole('heading', { name: 'Heute' })).toBeVisible();

	await row.click();
	await menu(page, 'Buchung löschen');
	await confirm(page, 'Löschen');
	await expect(row).toHaveCount(0);
});

test('English: the comma key of a German iPhone types the decimal point', async ({
	page
}, info) => {
	const type = async (label: string) => {
		const field = page.getByLabel(label);
		await page.goto('/budgets/neu');
		await field.pressSequentially('12,5');
		return field;
	};
	await expect(await type('Betrag pro Monat')).toHaveValue('12,5');
	setLanguage('en');
	const field = await type('Amount per month');
	// with a real keyboard both keys are there, and a comma may separate thousands
	await expect(field).toHaveValue(info.project.name === 'mobile' ? '12.5' : '12,5');
});

test('the browser translates the page: numbers keep their meaning', async ({ page }, info) => {
	const payee = `Translated ${info.project.name}`;
	setLanguage('en');
	await page.goto('/buchungen/neu');
	// what Chrome and Firefox do when they translate a page
	await page.evaluate(() => (document.documentElement.lang = 'de'));
	await page.getByLabel('Amount').fill('1,234.50');
	await page.getByLabel('Payee').fill(payee);
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page).toHaveURL('/buchungen');
	await expect(page.getByRole('link', { name: new RegExp(payee) })).toContainText('-€1,234.50');
});

test('a form from before the update to two languages is still read in German', async ({
	page,
	context
}, info) => {
	const payee = `Altes Formular ${info.project.name}`;
	await page.goto('/buchungen/neu');
	await page.getByLabel('Betrag').fill('1.234,50');
	await page.getByLabel('Empfänger').fill(payee);
	// the old page did not know the cookie that says which language a page has
	await page.evaluate(() =>
		Object.defineProperty(document, 'cookie', { get: () => '', set: () => undefined })
	);
	await context.clearCookies({ name: 'finanzen_language' });
	setLanguage('en');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	const row = page.getByRole('link', { name: new RegExp(payee) });
	await expect(row).toContainText('-€1,234.50');
});
