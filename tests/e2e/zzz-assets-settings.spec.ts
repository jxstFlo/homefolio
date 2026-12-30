import fs from 'node:fs';
import { expect, test } from './test.ts';
import {
	confirm,
	menu,
	pick,
	pickerValue,
	percentages,
	readableAmounts,
	downloadBackup,
	requestBackup,
	TEST_PASSWORD,
	toast
} from './helpers.ts';

// Runs last: it changes the net worth, and the restore test replaces the whole database.

test('assets, loans and goals', async ({ page }, info) => {
	const p = info.project.name;
	const car = `Auto ${p}`;
	const loan = `Autokredit ${p}`;
	// a name with an amount in it: with the percentage it would tell what is saved
	const goal = `Notgroschen 100.000 Euro ${p}`;

	// asset with a starting value, then revalued
	await page.goto('/vermoegen');
	await page
		.getByRole('region', { name: 'Sachwerte' })
		.getByRole('link', { name: 'Sachwert hinzufügen' })
		.click();
	const sheet = page.getByTestId('form-sheet');
	await expect(pickerValue(page, 'Kontoart')).toContainText('Sachwert');
	await sheet.getByLabel('Name').fill(car);
	await sheet.getByLabel('Startsaldo').fill('15.000,00');
	await sheet.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(sheet).toHaveCount(0);
	await expect(page).toHaveURL('/vermoegen');
	await page.getByRole('link', { name: new RegExp(car) }).click();
	await expect(page.getByTestId('asset-value')).toHaveText(/15\.000,00/);
	await page.getByRole('button', { name: 'Wert aktualisieren' }).click();
	await page.getByLabel('Wert', { exact: true }).fill('13.500');
	await page.getByLabel('Notiz').fill('Schätzung');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByTestId('asset-value')).toHaveText(/13\.500,00/);
	await expect(page.getByTestId('valuations')).toContainText('Schätzung');

	// loan: entered as remaining debt, counted as minus
	await page.goto('/konten/neu?art=loan');
	await page.getByLabel('Name').fill(loan);
	await page.getByLabel('Restschuld').fill('10.000,00');
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page).toHaveURL('/vermoegen');
	await page.getByRole('link', { name: new RegExp(loan) }).click();
	await expect(page.getByTestId('asset-value')).toHaveText(/10\.000,00/);
	await page.getByRole('button', { name: 'Restschuld aktualisieren' }).click();
	await page.getByLabel('Restschuld', { exact: true }).fill('9.650');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByTestId('asset-value')).toHaveText(/9\.650,00/);
	await page.goto('/vermoegen');
	await expect(page.getByRole('link', { name: new RegExp(loan) })).toContainText('-9.650,00');

	// goal measured on the Girokonto
	await page.getByRole('link', { name: 'Ziel anlegen', exact: true }).click();
	await sheet.getByLabel('Name').fill(goal);
	await sheet.getByLabel('Zielbetrag').fill('100.000');
	await sheet.getByLabel('Girokonto', { exact: true }).check();
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(sheet).toHaveCount(0);
	const row = page.getByTestId('goals').getByRole('link', { name: new RegExp(goal) });
	await expect(row).toContainText('/ 100.000,00 €');
	await expect(row.getByRole('progressbar')).toBeVisible();
	await page.screenshot({ path: info.outputPath('vermoegen.png'), fullPage: true });

	// privacy mode: the percentage stays, the amounts do not, not even the one in the name
	await page.evaluate(() => (document.documentElement.dataset.privacy = 'on'));
	expect(await readableAmounts(page)).toEqual([]);
	const shown = await percentages(page);
	expect(shown.hidden).toEqual([]);
	expect(shown.readable).toContainEqual(expect.stringMatching(/^\d+,\d\d\s%$/));
	// by its text: the dots are part of the accessible name now, and the other project has a goal too
	const own = page.getByTestId('goals').getByRole('link').filter({ hasText: goal });
	const inName = own.getByText(/^100\.000 Euro$/);
	await expect(inName).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
	await page.evaluate(() => (document.documentElement.dataset.privacy = 'off'));
});

test('privacy mode: percentages stay readable in the depot and the reports', async ({ page }) => {
	await page.goto('/');
	await page.getByTestId('privacy-toggle').click();
	try {
		for (const path of ['/', '/depot', '/depot/analyse', '/depot/durchschau', '/auswertungen']) {
			await page.goto(path);
			await expect(page.locator('html')).toHaveAttribute('data-privacy', 'on');
			expect(await readableAmounts(page), `${path}: readable amounts`).toEqual([]);
			const shown = await percentages(page);
			expect(shown.hidden, `${path}: hidden percentages`).toEqual([]);
			expect(shown.readable, `${path}: readable percentages`).not.toEqual([]);
		}
		// amount and percentage in one line: only the amount is hidden
		await page.goto('/depot');
		const gain = page.getByTestId('depot-gain');
		await expect(gain.locator('.amount')).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
		await expect(gain.getByText(/\d\s%/)).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)');
	} finally {
		await page.goto('/');
		await page.getByTestId('privacy-toggle').click();
	}
	await expect(page.locator('html')).toHaveAttribute('data-privacy', 'off');
});

test('asset linked to a price: live preview, price by hand, value follows it', async ({
	page
}, info) => {
	const p = info.project.name;
	const coins = `Münzen ${p}`;
	const ticker = p === 'mobile' ? 'TESTM1.DE' : 'TESTM2.DE';

	await page.goto('/vermoegen');
	await page
		.getByRole('region', { name: 'Sachwerte' })
		.getByRole('link', { name: 'Sachwert hinzufügen' })
		.click();
	const sheet = page.getByTestId('form-sheet');
	await sheet.getByLabel('Name').fill(coins);
	await sheet.getByRole('button', { name: 'An Preis gekoppelt' }).click();
	// the value comes from the price: no start balance to type
	await expect(sheet.getByLabel('Startsaldo')).toHaveCount(0);
	await pick(page, 'Preisquelle', 'Eigener Ticker');
	await sheet.getByLabel('Ticker').fill(ticker);
	await sheet.getByLabel('Menge').fill('10');
	await pick(page, 'Einheit', 'Stück');
	await sheet.getByLabel('Aufschlag').fill('2,5');
	const preview = sheet.getByTestId('price-preview');
	await expect(preview).toContainText('Aktueller Wert');
	await expect(preview).toContainText(/Noch kein Preis|Kursabruf ist in den Einstellungen/);
	await sheet.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(sheet).toHaveCount(0);
	await expect(page).toHaveURL('/vermoegen');

	// enter the price by hand: 10 × 12,3456 € × 1,025 = 126,54 €
	await page.getByRole('link', { name: new RegExp(coins) }).click();
	await expect(page.getByTestId('price-link')).toContainText(ticker);
	await expect(page.getByTestId('price-link')).toContainText('10 Stück');
	await expect(page.getByTestId('price-link')).toContainText('+2,5');
	await page.evaluate(() => (document.documentElement.dataset.privacy = 'on'));
	expect(await readableAmounts(page)).toEqual([]);
	const shown = await percentages(page);
	expect(shown.hidden).toEqual([]);
	expect(shown.readable).toContainEqual(expect.stringMatching(/^\+2,50\s%$/));
	await page.evaluate(() => (document.documentElement.dataset.privacy = 'off'));
	await menu(page, 'Preis eintragen');
	await page.getByLabel('Preis in EUR je Stück').fill('12,3456');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByTestId('asset-value')).toHaveText(/126,54/);
	await expect(page.getByTestId('asset-basis')).toContainText(`Folgt dem Preis von ${ticker}`);
	await expect(page.getByTestId('link-price')).toHaveText(/12,3456/);

	// the form shows the current value while typing
	await menu(page, 'Bearbeiten');
	await expect(sheet.getByTestId('price-preview')).toContainText(/126,54/);
	await sheet.getByLabel('Menge').fill('20');
	// 20 × 12,3456 × 1,025 = 253,08 €
	await expect(sheet.getByTestId('price-preview')).toContainText(/253,08/);
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(sheet).toHaveCount(0);
	// the sheet closes and the screen below shows the new value
	await expect(page.getByTestId('asset-value')).toHaveText(/253,08/);

	// 5 more: 25 × 12,3456 × 1,025 = 316,36 €
	const changes = page.getByTestId('quantity-changes');
	await page.getByTestId('add-quantity').getByRole('button').click();
	const purchase = page.getByRole('dialog', { name: 'Nachkauf oder Verkauf' });
	await purchase.getByLabel('Menge').fill('5');
	await purchase.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByTestId('asset-value')).toHaveText(/316,36/);
	await expect(changes).toContainText('+5 Stück');
	await expect(changes).toContainText('20 Stück');
	await expect(page.getByTestId('price-link')).toContainText('25 Stück');
	await page.evaluate(() => (document.documentElement.dataset.privacy = 'on'));
	// only the price itself stays readable: it is public
	expect(await readableAmounts(page)).toEqual([expect.stringMatching(/^12,3456\s€$/)]);
	await page.evaluate(() => (document.documentElement.dataset.privacy = 'off'));
	await page.screenshot({ path: info.outputPath('menge.png'), fullPage: true });

	// it cannot be corrected to selling more than there is: 20 − 21
	await changes
		.getByRole('button', { name: /Nachkauf \+?/ })
		.first()
		.click();
	const edit = page.getByRole('dialog', { name: 'Eintrag ändern' });
	await expect(edit.getByLabel('Menge')).toHaveValue('5');
	// hidden in privacy mode like every quantity
	await expect(edit.getByLabel('Menge')).toHaveClass(/\bamount\b/);
	await edit.getByRole('button', { name: 'Verkauf', exact: true }).click();
	await edit.getByLabel('Menge').fill('21');
	await edit.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(edit.getByRole('alert')).toContainText('weniger als nichts');
	// closed and opened again: the old message is gone
	await edit.getByRole('button', { name: 'Schließen' }).click();
	await expect(edit).toHaveCount(0);
	await page.getByTestId('add-quantity').getByRole('button').click();
	await expect(purchase.getByLabel('Menge')).toHaveValue('');
	await expect(purchase.getByRole('alert')).toHaveCount(0);
	await purchase.getByRole('button', { name: 'Schließen' }).click();
	await changes
		.getByRole('button', { name: /Nachkauf \+?/ })
		.first()
		.click();
	await expect(edit.getByLabel('Menge')).toHaveValue('5');
	await edit.getByRole('button', { name: 'Verkauf', exact: true }).click();
	await edit.getByLabel('Menge').fill('4');
	await edit.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	// 16 × 12,3456 × 1,025 = 202,47 €
	await expect(page.getByTestId('asset-value')).toHaveText(/202,47/);

	// the form of the asset shows the quantity at the start and the value of today
	await menu(page, 'Bearbeiten');
	await expect(sheet.getByLabel('Menge am Anfang')).toHaveValue('20');
	await expect(sheet.getByTestId('price-preview')).toContainText(/202,47/);
});

test('settings: export, password change, devices', async ({ page, browser }, info) => {
	await page.goto('/einstellungen');

	// CSV and JSON export
	const [csv] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('link', { name: 'Buchungen als CSV' }).click()
	]);
	expect(csv.suggestedFilename()).toMatch(/^finanzen-buchungen-\d{4}-\d{2}-\d{2}\.csv$/);
	const csvText = fs.readFileSync(await csv.path(), 'utf8');
	expect(csvText).toContain('Datum;Konto;Art;Betrag;Kategorie;Empfänger;Notiz;Tags');
	expect(csvText).toMatch(/\d{2}\.\d{2}\.\d{4};Girokonto;Ausgabe;-\d+,\d{2};/);

	const [json] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('link', { name: 'Alle Daten als JSON' }).click()
	]);
	const data = JSON.parse(fs.readFileSync(await json.path(), 'utf8'));
	expect(data.tables.transactions.length).toBeGreaterThan(0);
	expect(data.tables.users).toBeUndefined();

	// a second device shows up and can be signed out
	const other = await browser.newContext({ storageState: { cookies: [], origins: [] } });
	const otherPage = await other.newPage();
	await otherPage.goto(`${info.project.use.baseURL}/login`);
	await otherPage.getByLabel('Passwort').fill(TEST_PASSWORD);
	await otherPage.getByRole('button', { name: 'Anmelden', exact: true }).click();
	await expect(otherPage).toHaveURL(/\/$/);

	await page.reload();
	await expect(page.getByTestId('devices')).toContainText('dieses Gerät');
	await page.getByRole('button', { name: 'Alle anderen Geräte abmelden' }).click();
	await confirm(page, 'Abmelden');
	await expect(toast(page)).toContainText('Andere Geräte abgemeldet');
	await expect(page.getByTestId('devices').getByRole('listitem')).toHaveCount(1);
	await otherPage.goto(`${info.project.use.baseURL}/`);
	await expect(otherPage).toHaveURL(/\/login$/);
	await other.close();

	// password: wrong current one is refused; a change works and is changed back for the other tests
	const change = page.getByRole('dialog', { name: 'Passwort ändern' });
	await page.getByRole('button', { name: 'Passwort ändern' }).click();
	await change.getByLabel('Aktuelles Passwort').fill('falsch');
	await change.getByLabel('Neues Passwort', { exact: true }).fill('neues-passwort-1');
	await change.getByLabel('Neues Passwort wiederholen').fill('neues-passwort-1');
	await change.getByRole('button', { name: 'Passwort ändern' }).click();
	await expect(change.getByText('Das aktuelle Passwort stimmt nicht.')).toBeVisible();

	await change.getByLabel('Aktuelles Passwort').fill(TEST_PASSWORD);
	await change.getByLabel('Neues Passwort', { exact: true }).fill('neues-passwort-1');
	await change.getByLabel('Neues Passwort wiederholen').fill('neues-passwort-1');
	await change.getByRole('button', { name: 'Passwort ändern' }).click();
	await expect(toast(page)).toContainText('Passwort geändert');
	await expect(change).toHaveCount(0);
	await page.getByRole('button', { name: 'Passwort ändern' }).click();
	await change.getByLabel('Aktuelles Passwort').fill('neues-passwort-1');
	await change.getByLabel('Neues Passwort', { exact: true }).fill(TEST_PASSWORD);
	await change.getByLabel('Neues Passwort wiederholen').fill(TEST_PASSWORD);
	await change.getByRole('button', { name: 'Passwort ändern' }).click();
	await expect(toast(page)).toContainText('Passwort geändert');
});

test('backup: after waiting too long no broken file is saved', async ({ page }) => {
	await page.goto('/einstellungen');
	const sheet = await requestBackup(page);
	// a second request makes the first one invalid, like waiting five minutes or a restart
	const again = await page.request.post('/einstellungen?/backupCopy', {
		form: { password: TEST_PASSWORD },
		headers: { origin: new URL(page.url()).origin }
	});
	expect(again.ok()).toBe(true);
	let downloads = 0;
	page.on('download', () => downloads++);
	await sheet.getByRole('link', { name: 'Datei speichern' }).click();
	await expect(sheet.getByRole('alert')).toContainText('abgelaufen');
	expect(downloads).toBe(0);

	// the password again, and the file is there
	await sheet.getByLabel('Passwort').fill(TEST_PASSWORD);
	await sheet.getByRole('button', { name: 'Weiter' }).click();
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		sheet.getByRole('link', { name: 'Datei speichern' }).click()
	]);
	expect(download.suggestedFilename()).toMatch(/\.db\.verschluesselt$/);
	await expect(sheet).toHaveCount(0);
});

test('backup: download, then restore brings back the saved state', async ({
	page,
	browser
}, info) => {
	test.skip(info.project.name !== 'desktop', 'once is enough – it replaces the whole database');
	const marker = `Nur vor dem Restore ${Date.now()}`;

	await page.goto('/einstellungen');
	const download = await downloadBackup(page);
	const file = info.outputPath(download.suggestedFilename());
	await download.saveAs(file);
	expect(fs.readFileSync(file).subarray(0, 18).toString()).toBe('FINANZEN-SICHERUNG');
	// the link alone gives nothing away
	expect((await page.request.get('/einstellungen/backup')).status()).toBe(403);

	// something that happens after the backup …
	await page.goto('/konten/banken/neu');
	await page.getByLabel('Name').fill(marker);
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByTestId('bank-group').filter({ hasText: marker })).toBeVisible();

	// a wrong file is refused
	await page.goto('/einstellungen');
	const junk = info.outputPath('urlaub.db');
	fs.writeFileSync(junk, 'kein Backup');
	await page.getByRole('button', { name: 'Sicherung wiederherstellen …' }).click();
	const password = page.getByRole('dialog').getByLabel('Passwort');
	await page.getByLabel('Sicherungsdatei').setInputFiles(junk);
	await expect(password).toHaveCount(0);
	await page.getByLabel('Ja, alle aktuellen Daten ersetzen').check();
	await page.getByRole('button', { name: 'Wiederherstellen', exact: true }).click();
	await expect(
		page.getByRole('alert').filter({ hasText: 'keine Sicherung dieser App' })
	).toBeVisible();

	// … is gone after restoring the backup; login is required again
	await page.getByLabel('Sicherungsdatei').setInputFiles(file);
	await password.fill('falsches-passwort');
	await page.getByLabel('Ja, alle aktuellen Daten ersetzen').check();
	await page.getByRole('button', { name: 'Wiederherstellen', exact: true }).click();
	await expect(page.getByRole('alert').filter({ hasText: 'passt nicht' })).toBeVisible();
	// Too many failed sign-ins from before do not count for the password of the backup.
	const stranger = await browser.newContext({ storageState: { cookies: [], origins: [] } });
	const headers = { origin: new URL(page.url()).origin, 'x-sveltekit-action': 'true' };
	for (let i = 0; i < 6; i++)
		await stranger.request.post('/login', { headers, form: { password: 'falsches-passwort' } });
	await stranger.close();
	// the chosen file is still there, only the password has to be typed again
	await password.fill(TEST_PASSWORD);
	await page.getByRole('button', { name: 'Wiederherstellen', exact: true }).click();
	await expect(page).toHaveURL('/login?wiederhergestellt');
	await expect(page.getByRole('status')).toContainText('Sicherung wurde eingespielt');
	await page.getByLabel('Passwort').fill(TEST_PASSWORD);
	await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
	await expect(page).toHaveURL('/');

	await page.goto('/konten');
	await expect(page.getByTestId('bank-group').filter({ hasText: marker })).toHaveCount(0);
	await expect(page.getByRole('link', { name: /Girokonto/ }).first()).toBeVisible();
	// the state from before the restore was saved automatically
	await page.goto('/einstellungen');
	await expect(page.getByTestId('backup-count')).not.toHaveText('0');
});
