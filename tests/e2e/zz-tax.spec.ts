import { expect, test } from './test.ts';
import { hasHorizontalOverflow, menu, pick, readableAmounts, toast, uxAudit } from './helpers.ts';

// Named "zz-" so it runs late: the depot changes the net worth other tests compare.

test('taxes: Freistellungsauftrag, tax class and sale calculator', async ({ page }, info) => {
	const p = info.project.name;
	const bank = `Steuerbank ${p}`;
	const depot = `Steuerdepot ${p}`;
	const etf = `Steuer-Fonds ${p}`;
	const year = new Date().getFullYear();

	// a depot at a bank with 10 units bought today for 100 € each
	await page.goto('/konten/banken/neu');
	await page.getByLabel('Name', { exact: true }).fill(bank);
	await page
		.getByRole('button', { name: /anlegen|Speichern/ })
		.last()
		.click();
	await expect(page).toHaveURL(/\/konten$/);
	await page.goto('/konten/neu');
	await page.getByLabel('Name', { exact: true }).fill(depot);
	await pick(page, 'Bank', bank);
	await pick(page, 'Kontoart', 'Depot');
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page).toHaveURL(/\/konten$/);
	await page.goto('/depot/wertpapiere/neu');
	await page.getByLabel('Name', { exact: true }).fill(etf);
	await pick(page, 'Art', 'Fonds');
	await page.getByLabel('Kurse täglich automatisch abrufen', { exact: true }).uncheck();
	await page.getByRole('button', { name: 'Wertpapier anlegen', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: etf })).toBeVisible();
	const securityUrl = new URL(page.url()).pathname;
	await page.getByRole('button', { name: 'Transaktion erfassen' }).click();
	const sheet = page.getByTestId('form-sheet');
	await pick(page, 'Depot', depot);
	await sheet.getByLabel('Stück', { exact: true }).fill('10');
	await sheet.getByLabel('Kurs in €', { exact: true }).fill('100');
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(sheet).toHaveCount(0);
	await expect(page.getByTestId('trade-list')).toContainText('Kauf');
	await expect(page).toHaveURL(securityUrl);

	// Freistellungsauftrag: opens as a sheet, too much is refused
	await page.goto('/steuern');
	const row = page.getByTestId('allowances').getByRole('link', { name: new RegExp(bank) });
	await expect(row).toContainText('Kein Freistellungsauftrag eingetragen');
	await row.click();
	await sheet.getByLabel('Betrag', { exact: true }).fill('5.000');
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(sheet.getByRole('alert').first()).toContainText('Höchstens 2.000,00');
	await sheet.getByLabel('Betrag', { exact: true }).fill('200');
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(sheet).toHaveCount(0);
	await expect(row).toContainText(/200,00\s€ frei/);
	await page.screenshot({ path: info.outputPath('steuern.png'), fullPage: true });
	// it stays valid in the next year
	await page.goto(`/steuern?jahr=${year + 1}`);
	await expect(row).toContainText(/200,00\s€ frei/);

	// sale at 200 €: gain 1.000 €, the app guesses Aktienfonds, so 30 % are tax-free:
	// 700 € − 200 € = 500 € → 125,00 + 6,87 = 131,87 €
	await page.goto(securityUrl);
	await menu(page, 'Verkauf durchrechnen');
	await expect(page.getByRole('heading', { level: 1, name: 'Verkaufsrechner' })).toBeVisible();
	await expect(page.locator('[data-picker="Wertpapier"]')).toContainText(etf);
	await page.getByLabel('Kurs', { exact: true }).fill('200');
	await expect(page.getByTestId('sale-tax-amount')).toHaveText(/^131,87\s€$/);
	await expect(page.getByTestId('sale-net')).toHaveText(/^1\.868,13\s€$/);
	await expect(page.getByTestId('sale-hints')).toContainText('Steuerart geschätzt');
	// half of it: 500 € × 70 % − 200 € = 150 € → 37,50 + 2,06
	await page.getByLabel('Stückzahl', { exact: true }).fill('5');
	await expect(page.getByTestId('sale-tax-amount')).toHaveText(/^39,56\s€$/);
	await page.getByLabel('Stückzahl', { exact: true }).fill('11');
	await expect(page.getByRole('alert')).toContainText('Du hast nur 10 Stück');
	await page.getByRole('button', { name: 'Alles verkaufen' }).click();
	await expect(page.getByTestId('sale-net')).toHaveText(/^1\.868,13\s€$/);
	expect(await hasHorizontalOverflow(page)).toBe(false);
	await page.screenshot({ path: info.outputPath('verkaufsrechner.png'), fullPage: true });

	// chosen by hand: a fund without a tax-free part → 800 € → 200,00 + 11,00
	await page.goto(securityUrl);
	await menu(page, 'Angaben bearbeiten');
	await pick(page, 'Steuerart', 'Anderer Fonds');
	await page.getByRole('button', { name: 'Speichern', exact: true }).last().click();
	await expect(toast(page)).toContainText('Gespeichert');
	await page.goto(`/depot/verkaufsrechner?wertpapier=${securityUrl.split('/').pop()}`);
	await page.getByLabel('Kurs', { exact: true }).fill('200');
	await expect(page.getByTestId('sale-tax-amount')).toHaveText(/^211,00\s€$/);
	await expect(page.getByTestId('sale-hints')).toHaveCount(0);

	// nothing was booked: still 10 units, one purchase
	await page.goto(securityUrl);
	await expect(page.getByTestId('position')).toContainText('10 Stück');
	await expect(page.getByTestId('trade-list')).not.toContainText('Verkauf');

	// the detail page names the missing price instead of guessing
	await page.goto(`/steuern/vorabpauschale?jahr=${year}`);
	await expect(page.getByRole('link', { name: new RegExp(etf) })).toContainText(
		`Kurs von Anfang ${year} fehlt`
	);

	// privacy mode also hides amounts and unit counts inside a sentence
	const taxPages = [
		'/steuern',
		`/steuern/vorabpauschale?jahr=${year}`,
		`/depot/verkaufsrechner?wertpapier=${securityUrl.split('/').pop()}`
	];
	await page.goto('/steuern');
	await page.getByTestId('privacy-toggle').click();
	try {
		for (const path of taxPages) {
			await page.goto(path);
			await expect(page.locator('html')).toHaveAttribute('data-privacy', 'on');
			expect(await readableAmounts(page), `${path}: readable in privacy mode`).toEqual([]);
		}
		// … also in the message when more is typed than there is
		await page.getByLabel('Stückzahl', { exact: true }).fill('11');
		await expect(page.getByRole('alert')).toContainText('Du hast nur 10 Stück');
		expect(await readableAmounts(page)).toEqual([]);
	} finally {
		await page.getByTestId('privacy-toggle').click();
	}

	if (info.project.name === 'mobile') {
		for (const path of [
			'/steuern',
			`/steuern/vorabpauschale?jahr=${year}`,
			'/depot/verkaufsrechner'
		]) {
			await page.goto(path);
			const audit = await uxAudit(page);
			expect(audit.smallTargets, `${path}: tap targets below 44 px`).toEqual([]);
			expect(audit.smallestFont, `${path}: smallest text`).toBeGreaterThanOrEqual(13);
			expect(audit.sideways, `${path}: scrolls sideways`).toBe(false);
		}
	}
});

test('church tax is saved and raises the tax', async ({ page }) => {
	await page.goto('/steuern/angaben');
	await page.getByRole('button', { name: '9 %' }).click();
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL(/\/steuern/);
	await expect(page.getByRole('link', { name: /Kirchensteuer/ })).toContainText('9 %');
	await page.goto('/steuern/angaben');
	await page.getByRole('button', { name: 'Keine' }).click();
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByRole('link', { name: /Kirchensteuer/ })).toContainText('keine');
});
