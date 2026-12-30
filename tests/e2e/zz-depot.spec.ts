import { expect, test } from './test.ts';
import { hasHorizontalOverflow, menu, pick, pickerValue, toast } from './helpers.ts';

// Named "zz-" so it runs last: the depot changes the net worth other tests compare.

test('depot: security, buy with counter-booking, price, sale, savings plan', async ({
	page
}, info) => {
	const p = info.project.name;
	const depot = `Depot ${p}`;
	const etf = `Welt-ETF ${p}`;

	// a depot is an account of type "Depot"
	await page.goto('/konten/neu');
	await page.getByLabel('Name', { exact: true }).fill(depot);
	await pick(page, 'Kontoart', 'Depot');
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page).toHaveURL('/konten');

	// security
	await page.goto('/depot/wertpapiere/neu');
	await page.getByLabel('Name', { exact: true }).fill(etf);
	await page.getByLabel('ISIN', { exact: true }).fill('zz');
	await page.getByRole('button', { name: 'Wertpapier anlegen', exact: true }).click();
	await expect(page.getByRole('alert').first()).toContainText('ISIN hat 12 Zeichen');
	await page
		.getByLabel('ISIN', { exact: true })
		.fill(p === 'mobile' ? 'IE00TEST0001' : 'IE00TEST0002');
	await page.getByLabel('Kurse täglich automatisch abrufen', { exact: true }).uncheck();
	await page.getByRole('button', { name: 'Wertpapier anlegen', exact: true }).click();
	await expect(toast(page)).toContainText('Gespeichert');
	await expect(page.getByRole('heading', { level: 1, name: etf })).toBeVisible();

	// buy 10 × 100,00 € + 1,00 € fee, paid from the Girokonto – the main action opens a sheet
	await page.getByRole('button', { name: 'Transaktion erfassen' }).click();
	const sheet = page.getByTestId('form-sheet');
	await expect(sheet.getByTestId('sheet-title')).toHaveText('Neue Transaktion');
	await pick(page, 'Depot', depot);
	await expect(pickerValue(page, 'Wertpapier')).toContainText(etf);
	await sheet.getByLabel('Stück', { exact: true }).fill('10');
	await sheet.getByLabel('Kurs in €', { exact: true }).fill('100');
	await expect(sheet.getByTestId('trade-preview')).toHaveText(/Ergibt 1\.000,00\s€/);
	await sheet.getByLabel('Gebühren', { exact: true }).fill('1');
	await pick(page, 'Gegenbuchung auf Konto', 'Girokonto');
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(sheet).toHaveCount(0);
	await expect(page.getByTestId('trade-list')).toContainText('Kauf');
	await expect(page.getByTestId('trade-list')).toContainText('-1.001,00');

	// the money left the Girokonto as a neutral booking
	await page.goto(`/buchungen?q=${encodeURIComponent(etf)}`);
	const cashRow = page.getByRole('link', { name: new RegExp(`Kauf ${etf}`) });
	await expect(cashRow).toContainText('-1.001,00');
	await cashRow.click();
	await expect(page.getByText('gehört zu einer Depot-Transaktion')).toBeVisible();

	// a new price changes value and gain: 10 × 112,50 € = 1.125,00 € → +124,00 €
	await page.goto('/depot/wertpapiere');
	await page.getByRole('link', { name: new RegExp(etf) }).click();
	await page.getByRole('button', { name: 'Kurs eintragen' }).click();
	await page.getByLabel(/Kurs in EUR/).fill('112,50');
	await page.getByRole('button', { name: 'Kurs speichern' }).click();
	await expect(toast(page)).toContainText('Kurs gespeichert');
	await expect(page.getByTestId('chart')).toHaveAttribute('data-ready', 'true');
	await page.waitForTimeout(600);
	await page.screenshot({ path: info.outputPath('wertpapier.png'), fullPage: true });

	await page.goto('/depot');
	const position = page.getByTestId('positions').getByRole('link', { name: new RegExp(etf) });
	await expect(position).toContainText('1.125,00');
	await expect(position).toContainText('+12,39 %');
	await expect(page.getByTestId('depot-gain')).toContainText('seit Kauf');
	await expect(page.getByTestId('chart')).toHaveAttribute('data-ready', 'true');
	await page.getByRole('button', { name: 'Max', exact: true }).click();
	await page.screenshot({ path: info.outputPath('depot.png'), fullPage: true });
	// the number of shares is one tap away
	await position.click();
	await expect(page.getByTestId('position')).toContainText('10 Stück');
	await expect(page.getByTestId('position-value')).toHaveText(/^1\.125,00\s€$/);
	await expect(page.getByTestId('position-gain')).toContainText('+124,00');

	// selling more than held is refused
	await page.goto('/depot/transaktionen/neu');
	await pick(page, 'Art', 'Verkauf');
	await pick(page, 'Depot', depot);
	await pick(page, 'Wertpapier', etf);
	await page.getByLabel('Stück', { exact: true }).fill('11');
	await page.getByLabel('Kurs in €', { exact: true }).fill('112,50');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByRole('alert').first()).toContainText('nicht im Depot');
	await page.getByLabel('Stück', { exact: true }).fill('4');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/depot/transaktionen');
	const sale = page.getByTestId('trade-list').getByRole('listitem').filter({ hasText: etf });
	await expect(sale.filter({ hasText: 'Verkauf ·' }).first()).toBeVisible();

	await page.goto('/depot');
	await position.click();
	await expect(page.getByTestId('position')).toContainText('6 Stück');

	// savings plan due today: 50,00 € at 112,50 € → 0,444444 shares
	await page.goto('/depot/sparplaene/neu');
	await pick(page, 'Wertpapier', etf);
	await page.getByLabel('Betrag je Ausführung', { exact: true }).fill('50');
	await pick(page, 'In welches Depot', depot);
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByRole('link', { name: new RegExp(etf) })).toContainText('monatlich');
	await page.goto('/depot/transaktionen');
	await expect(page.getByTestId('trade-list').getByRole('link').first()).toContainText(
		'0,444444 Stück'
	);
	await expect(page.getByTestId('trade-list').getByRole('link').first()).toContainText('Sparplan');

	// analysis: return figures, allocation and yearly income
	await page.goto('/depot/wertpapiere');
	await page.getByRole('link', { name: new RegExp(etf) }).click();
	await menu(page, 'Aufteilung bearbeiten');
	await pick(page, 'Index', 'MSCI World');
	await page.getByLabel('Regionen', { exact: true }).fill('USA 60, Europa 30');
	await page.getByRole('button', { name: 'Aufteilung speichern' }).click();
	await expect(page.getByRole('alert').filter({ hasText: '100 %' }).first()).toBeVisible();
	await page.getByLabel('Regionen', { exact: true }).fill('USA 60, Europa 40');
	await page.getByRole('button', { name: 'Aufteilung speichern' }).click();
	await expect(toast(page)).toContainText('Gespeichert');
	// composition: own regions, countries from the bundled MSCI World data
	const composition = page.getByTestId('composition');
	await expect(composition.getByTestId('composition-list')).toContainText('USA');
	await expect(composition.getByTestId('composition-list')).toContainText('60,00 %');
	await expect(composition).toContainText('von dir eingetragen');
	await composition.getByRole('button', { name: 'Land', exact: true }).click();
	await expect(composition.getByTestId('composition-list')).toContainText('71,90 %');
	await expect(composition).toContainText('Grunddaten des Index');
	await expect(composition).toContainText('Index: MSCI World (von dir gewählt)');

	await page.goto('/depot/analyse');
	await expect(page.getByTestId('ttwror')).toHaveText(/^[+-]\d/);
	await expect(page.getByTestId('performance-table')).toContainText(etf);

	// look-through over the whole portfolio
	await page.getByRole('link', { name: /Insights/ }).click();
	await expect(page).toHaveURL('/depot/durchschau');
	await expect(page.getByTestId('look-through')).toContainText('USA');
	await expect(page.getByTestId('fund-sources')).toContainText(etf);
	await expect(page.getByText('Anbieterdaten sind aus.')).toBeVisible();
	await page.getByRole('link', { name: 'Land', exact: true }).click();
	await expect(page).toHaveURL('/depot/durchschau?nach=country');
	await expect(page.getByTestId('look-through')).toContainText('Japan');
	await expect(page.getByTestId('look-through')).toContainText(/Weitere \(\d+\)/);
	await expect(page.getByRole('link', { name: 'Land', exact: true })).toHaveAttribute(
		'aria-current',
		'true'
	);
	expect(await hasHorizontalOverflow(page)).toBe(false);
	await page.waitForTimeout(800);
	await page.screenshot({ path: info.outputPath('durchschau.png'), fullPage: true });
	// the same page for one depot, reached from "Konten"
	await page.goto('/konten');
	await page.getByRole('link', { name: new RegExp(depot) }).click();
	await page.getByRole('link', { name: /Insights/ }).click();
	await expect(page).toHaveURL(/\/depot\/durchschau\?konto=/);
	await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
	await expect(page.getByText(`Nur „${depot}“`)).toBeVisible();
	await page.getByRole('link', { name: 'Land', exact: true }).click();
	await expect(page).toHaveURL(/konto=.+&nach=country/);
	await expect(page.getByTestId('look-through')).toContainText('Japan');
	await page.getByTestId('back').click();
	await expect(page.getByRole('heading', { level: 1, name: depot })).toBeVisible();

	await page.goto('/depot/analyse');
	// sold 4 shares bought at 100,10 € for 112,50 € → 49,60 € realized
	// (both test projects share the database, so the second run sees twice the amount)
	await expect(page.getByTestId('income-years')).toContainText(/\+(49,60|99,20)/);
	await page.getByRole('link', { name: '1M', exact: true }).click();
	await expect(page.getByRole('link', { name: '1M', exact: true })).toHaveAttribute(
		'aria-current',
		'true'
	);
	await page.waitForTimeout(800);
	await page.screenshot({ path: info.outputPath('analyse.png'), fullPage: true });

	// the depot appears on the dashboard and in the accounts
	await page.goto('/');
	await expect(page.getByTestId('depot-value')).toHaveText(/[1-9][\d.]*,\d{2}\s€$/);
	await page.goto('/konten');
	await expect(page.getByRole('link', { name: new RegExp(depot) })).not.toContainText(/\s0,00\s€/);
});

test('depot: contradictory quantity, price and total are asked back', async ({ page }, info) => {
	const suffix = `${info.project.name}-${info.retry}${info.repeatEachIndex}`;
	const depot = `Rückfrage ${suffix}`;
	const etf = `Rückfrage-ETF ${suffix}`;
	await page.goto('/konten/neu');
	await page.getByLabel('Name', { exact: true }).fill(depot);
	await pick(page, 'Kontoart', 'Depot');
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page).toHaveURL('/konten');
	await page.goto('/depot/wertpapiere/neu');
	await page.getByLabel('Name', { exact: true }).fill(etf);
	await page.getByLabel('Kurse täglich automatisch abrufen', { exact: true }).uncheck();
	await page.getByRole('button', { name: 'Wertpapier anlegen', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: etf })).toBeVisible();

	await page.getByRole('button', { name: 'Transaktion erfassen' }).click();
	const sheet = page.getByTestId('form-sheet');
	await pick(page, 'Depot', depot);
	await sheet.getByLabel('Stück', { exact: true }).fill('1');
	await sheet.getByLabel('Kurs in €', { exact: true }).fill('10');
	await sheet.getByLabel('Betrag in €', { exact: true }).fill('50');
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	const question = page.getByTestId('action-sheet');
	await expect(question).toContainText('Welcher Wert stimmt nicht?');
	await expect(question).toContainText(/1 × 10\s€ sind 10,00\s€, eingetragen sind 50\s€/);
	await expect(question.getByRole('button', { name: /Kurs ändern auf 50,00/ })).toBeVisible();
	await expect(question.getByRole('button', { name: /Betrag ändern auf 10,00/ })).toBeVisible();
	await page.waitForTimeout(400);
	await page.screenshot({ path: info.outputPath('rueckfrage.png') });

	// "Abbrechen" saves nothing and keeps what was typed
	await question.getByRole('button', { name: 'Abbrechen' }).click();
	await expect(question).toHaveCount(0);
	await expect(sheet.getByLabel('Betrag in €', { exact: true })).toHaveValue('50');
	await page.waitForTimeout(400); // right after it, the same place would count as a double tap

	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(question).toContainText('Welcher Wert stimmt nicht?');
	await page.waitForTimeout(400); // a click while it still slides in can get lost
	await question.getByRole('button', { name: 'Stück ändern auf 5' }).click();
	await expect(sheet).toHaveCount(0);
	const row = page.getByTestId('trade-list').getByRole('link').first();
	await expect(row).toContainText('5 Stück');
	await expect(row).toContainText('-50,00');
});

test('Insights: another tab stays open when the fund data arrives', async ({ page }) => {
	await page.goto('/einstellungen');
	const provider = page.getByLabel('Daten der Fondsanbieter laden');
	await provider.check({ force: true });
	await expect(toast(page)).toContainText('Gespeichert');

	// a slow answer; the providers themselves are never asked in tests
	await page.route(/\?\/refresh/, async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 2500));
		await route.fulfill({
			contentType: 'application/json',
			body: JSON.stringify({
				type: 'success',
				status: 200,
				location: '/depot/durchschau',
				data: '[{"refreshed":1},"Alles aktuell"]'
			})
		});
	});
	await page.goto('/depot/durchschau');
	await expect(page.locator('html')).toHaveAttribute('data-ready', '1');
	await page.getByRole('button', { name: 'Jetzt aktualisieren' }).click();
	await expect(page.getByText('Wird aktualisiert …')).toBeVisible();
	await page.waitForTimeout(700);
	await page.evaluate(() =>
		document.querySelector<HTMLAnchorElement>('nav a[href="/konten"]')!.click()
	);
	await expect(page).toHaveURL('/konten');
	await expect(toast(page)).toContainText('Alles aktuell');
	await page.waitForTimeout(1000);
	await expect(page).toHaveURL('/konten');

	await page.goto('/einstellungen');
	await provider.uncheck({ force: true });
	await expect(toast(page)).toContainText('Gespeichert');
});
