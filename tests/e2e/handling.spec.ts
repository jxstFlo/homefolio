import { expect, test } from './test.ts';
import { closeDock, confirm, hasHorizontalOverflow, menu, save } from './helpers.ts';

// Small things that would get in the way while using the app.

test('Escape closes only the selection, not the form below it', async ({ page }) => {
	await page.goto('/konten');
	await page.locator('a[href^="/konten/neu"]:visible').first().click();
	const name = page.getByTestId('form-sheet').getByLabel('Name', { exact: true });
	await name.fill('Escape-Konto');
	await page.locator('[data-picker="Kontoart"]').click();
	await expect(page.getByRole('listbox', { name: 'Kontoart' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('listbox', { name: 'Kontoart' })).toHaveCount(0);
	// longer than a sheet needs to slide out
	await page.waitForTimeout(600);
	await expect(name).toHaveValue('Escape-Konto');
	await expect(name).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByTestId('form-sheet')).toHaveCount(0);
});

test('a second tap right after opening does not close the form again', async ({ page }) => {
	await page.goto('/buchungen');
	await page.locator('a[href="/buchungen/neu"]:visible').last().click();
	const backdrop = page.getByTestId('form-sheet').getByRole('button', { name: 'Schließen' });
	await backdrop.first().evaluate((button: HTMLButtonElement) => button.click());
	await page.waitForTimeout(600);
	await expect(page.getByTestId('form-sheet').getByLabel('Empfänger')).toBeVisible();
	// later a tap beside the form still closes it
	await backdrop.first().evaluate((button: HTMLButtonElement) => button.click());
	await expect(page.getByTestId('form-sheet')).toHaveCount(0);
});

test('Mac: typing right after opening goes into the amount', async ({ page }, info) => {
	test.skip(info.project.name !== 'desktop', 'needs a keyboard');
	await page.goto('/buchungen');
	await page.locator('a[href="/buchungen/neu"]:visible').first().click();
	await expect(page.getByLabel('Betrag', { exact: true })).toBeFocused();
	await page.keyboard.type('12,5');
	await expect(page.getByLabel('Betrag', { exact: true })).toHaveValue('12,5');
});

test('a long tag stays inside the form and can be removed', async ({ page }) => {
	await page.goto('/buchungen/neu');
	await closeDock(page);
	const tag = 'Sommerurlaub-mit-der-ganzen-Familie-2026-und-noch-mehr';
	await page.getByLabel('Tags', { exact: true }).pressSequentially(tag);
	await page.keyboard.press('Enter');
	const remove = page.getByRole('button', { name: /^Tag Sommerurlaub/ });
	const box = (await remove.boundingBox())!;
	expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
	expect(await hasHorizontalOverflow(page)).toBe(false);
	// as long as the server stores it – nothing is cut off silently
	await expect(remove).toHaveAccessibleName(`Tag ${tag.slice(0, 40)} entfernen`);
	await remove.click();
	await expect(remove).toHaveCount(0);
});

test('a loan is entered as remaining debt and lowers the net worth', async ({ page }, info) => {
	const name = `Kredit ${info.project.name}`;
	await page.goto('/konten/neu?art=loan');
	await page.getByLabel('Name', { exact: true }).fill(name);
	await page.getByLabel('Restschuld').fill('5000');
	await save(page, 'Konto anlegen');
	await expect(page).toHaveURL(/\/vermoegen/);
	const row = page.getByRole('link', { name: new RegExp(name) });
	await expect(row).toContainText('-5.000,00');

	// the form shows the debt again without a minus sign and keeps it
	await row.click();
	// the list has a "⋯" menu of its own, without "Bearbeiten"
	await expect(page).toHaveURL(/\/vermoegen\/[\w-]{36}/);
	await menu(page, 'Bearbeiten');
	await expect(page.getByTestId('form-sheet').getByLabel('Restschuld')).toHaveValue('5.000,00');
	await save(page);
	await expect(page.getByTestId('form-sheet')).toHaveCount(0);
	await page.getByRole('link', { name: 'Zurück: Vermögen' }).click();
	await expect(row).toContainText('-5.000,00');

	await row.click();
	await expect(page).toHaveURL(/\/vermoegen\/[\w-]{36}/);
	await page.goto(new URL(page.url()).pathname.replace('/vermoegen/', '/konten/'));
	await menu(page, 'Konto löschen');
	await confirm(page, 'Konto löschen');
	await expect(page).toHaveURL(/\/konten(\?|$)/);
	await page.goto('/vermoegen');
	await expect(row).toHaveCount(0);
});

test('privacy mode also hides the bookings on the page of an account', async ({ page }) => {
	await page.goto('/buchungen/neu');
	await page.getByLabel('Betrag', { exact: true }).fill('7,77');
	await closeDock(page);
	await page.getByLabel('Konto', { exact: true }).last().click();
	await page.getByTestId('account-tiles').getByRole('button', { name: 'Girokonto' }).click();
	await save(page);
	await expect(page).toHaveURL(/\/buchungen(\?|$)/);
	await page.goto('/konten');
	await page
		.getByRole('link', { name: /Girokonto/ })
		.first()
		.click();
	await expect(page.getByText('Letzte Buchungen')).toBeVisible();
	const amount = page.locator('a[href^="/buchungen/"] .amount').first();
	const colour = () => amount.evaluate((el) => getComputedStyle(el).color);
	expect(await colour()).not.toBe('rgba(0, 0, 0, 0)');
	await page.getByTestId('privacy-toggle').click();
	await expect.poll(colour).toBe('rgba(0, 0, 0, 0)');
	await page.getByTestId('privacy-toggle').click();
	await expect.poll(colour).not.toBe('rgba(0, 0, 0, 0)');
});

test('switching the period keeps the scroll position', async ({ page }) => {
	await page.goto('/auswertungen');
	await page.evaluate(() => window.scrollTo(0, 60));
	await page.getByRole('link', { name: 'Jahr', exact: true }).click();
	await expect(page).toHaveURL(/jahr/);
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(60);
});

test('a filter entered the wrong way round is turned', async ({ page }) => {
	await page.goto('/buchungen?min=50&max=abc');
	await expect(page.getByTestId('filter-chips')).toContainText('50,00 – … €');
	await page.goto('/buchungen?min=9000&max=0,01');
	await expect(page.getByTestId('filter-chips')).toContainText('0,01 – 9.000,00 €');
});

test('a double tap on "Abbrechen" in the "⋯" menu does not save the booking behind it', async ({
	page,
	request
}, info) => {
	await page.goto('/konten');
	const account = page.getByTestId('bank-group').getByRole('link', { name: /Girokonto/ });
	const id = '01940000-0000-7000-8000-' + Date.now().toString(16).padStart(12, '0');
	const booked = await request.post('/api/transactions', {
		data: {
			id,
			type: 'expense',
			accountId: (await account.first().getAttribute('href'))!.split('/').pop(),
			date: '2026-11-14',
			amountCents: 100,
			payee: `Doppeltipp ${info.project.name}`
		}
	});
	expect(booked.status()).toBe(201);
	await page.goto('/buchungen?q=Doppeltipp');
	await page.getByTestId('transaction-list').locator('a').first().click();
	await expect(page.getByTestId('form-sheet')).toBeVisible();
	await page.getByTestId('menu').last().click();
	const cancel = page.getByRole('button', { name: 'Abbrechen', exact: true });
	await cancel.click({ trial: true }); // slid in
	const box = (await cancel.boundingBox())!;
	const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
	await page.mouse.click(...at, { clickCount: 2, delay: 40 });
	await expect(page.getByTestId('action-sheet')).toHaveCount(0);
	// on the phone "Speichern" lies right behind it
	if (info.project.name === 'mobile') {
		const behind = await page.evaluate(
			([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.textContent?.trim(),
			at
		);
		expect(behind).toBe('Speichern');
	}
	await page.waitForTimeout(600);
	await expect(page.getByTestId('form-sheet')).toBeVisible();
	await expect(page.getByTestId('toast')).toHaveCount(0);

	// a moment later the same place works as usual
	if (info.project.name === 'mobile') {
		await page.mouse.click(...at);
		await expect(page.getByTestId('form-sheet')).toHaveCount(0);
	}
});
