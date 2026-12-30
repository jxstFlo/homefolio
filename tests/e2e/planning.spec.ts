import { type Page } from '@playwright/test';
import { expect, test } from './test.ts';
import { chooseCategory, chooseOption, closeDock, confirm, menu, pick, toast } from './helpers.ts';

// Shared database across both projects: every test works with its own names.

async function book(page: Page, amount: string, category: string, payee: string) {
	await page.goto('/buchungen/neu');
	await page.getByLabel('Betrag').fill(amount);
	await chooseCategory(page, category);
	await page.getByLabel('Empfänger').fill(payee);
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/buchungen');
}

async function createCategory(page: Page, name: string) {
	await page.goto('/kategorien/neu');
	await page.getByLabel('Name').fill(name);
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/kategorien');
	await expect(page.getByRole('link', { name })).toBeVisible();
}

test('categories: create, use, merge', async ({ page }, info) => {
	const name = `Haustier ${info.project.name}`;
	const payee = `Tierarzt ${info.project.name}`;
	await createCategory(page, name);
	await book(page, '45', name, payee);
	await expect(page.getByRole('link', { name: new RegExp(payee) })).toContainText(name);

	await page.goto('/kategorien');
	await page.getByRole('link', { name }).click();
	await menu(page, 'Zusammenführen …');
	await pick(page, 'Zielkategorie', 'Sonstiges');
	await page.getByRole('button', { name: 'Zusammenführen', exact: true }).click();
	await expect(toast(page)).toContainText('Gespeichert');
	await expect(page).toHaveURL('/kategorien');
	await expect(page.getByRole('link', { name })).toHaveCount(0);

	await page.goto(`/buchungen?q=${encodeURIComponent(payee)}`);
	await expect(page.getByRole('link', { name: new RegExp(payee) })).toContainText('Sonstiges');
});

test('split a booking over two categories and tag it', async ({ page }, info) => {
	const payee = `Drogeriemarkt ${info.project.name}`;
	const tag = `Ausflug${info.project.name}`;
	await page.goto('/buchungen/neu');
	await page.getByLabel('Betrag').fill('54,30');
	await page.getByLabel('Empfänger').fill(payee);
	await page.getByLabel('Tags').fill(tag);
	await page.getByRole('button', { name: 'Auf mehrere Kategorien aufteilen' }).click();
	await page.getByTestId('split-category-1').getByRole('button').click();
	await chooseOption(page, 'Kategorie', 'Lebensmittel');
	await page.getByLabel('Betrag Teil 1').fill('41,80');
	await page.getByTestId('split-category-2').getByRole('button').click();
	await chooseOption(page, 'Kategorie', 'Gesundheit');
	await page.getByLabel('Betrag Teil 2').fill('12,00');
	await expect(page.getByText('Noch zu verteilen: 0,50 €')).toBeVisible();

	// the server refuses parts that do not add up
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByRole('alert').filter({ hasText: 'Teilbeträge' }).first()).toBeVisible();

	await page.getByLabel('Betrag Teil 2').fill('12,50');
	await expect(page.getByText('Alles verteilt')).toBeVisible();
	await page.screenshot({ path: info.outputPath('aufteilen.png'), fullPage: true });
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();

	const row = page.getByRole('link', { name: new RegExp(payee) });
	await expect(row).toContainText('Aufgeteilt');
	await expect(row).toContainText(`#${tag}`);
	await expect(row).toContainText('-54,30');

	// found through the category of a part and through the tag
	await page.goto(`/buchungen?tag=${tag}`);
	await expect(page.getByTestId('transaction-list').getByRole('link')).toHaveCount(1);

	// the parts are still there when editing
	await page.getByRole('link', { name: new RegExp(payee) }).click();
	await expect(page.getByLabel('Betrag Teil 1')).toHaveValue('41,80');
	await expect(page.getByTestId('split-category-2')).toContainText('Gesundheit');
});

test('templates: a chip in the booking form fills it, Speichern books it', async ({
	page
}, info) => {
	const name = `Kaffee ${info.project.name}`;
	await page.goto('/vorlagen/neu');
	await page.getByLabel('Name').fill(name);
	await page.getByLabel('Betrag').fill('3,50');
	await pick(page, 'Kategorie', 'Freizeit');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByRole('link', { name: new RegExp(name) })).toContainText('-3,50');

	await page.goto('/buchungen/neu');
	const chip = page.getByTestId('template-chips').getByRole('button', { name: new RegExp(name) });
	await expect(chip).toContainText('3,50');
	// the big keypad covers the lower half of the small test screen
	await closeDock(page);
	await chip.click();
	// filled, but nothing saved yet
	await expect(page).toHaveURL('/buchungen/neu');
	await expect(page.getByLabel('Betrag')).toHaveValue('3,50');
	await expect(page.getByTestId('category-value')).toHaveText('Freizeit');
	await expect(page.getByLabel('Empfänger')).toHaveValue(name);
	await expect(chip).toHaveAttribute('aria-pressed', 'true');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/buchungen');
	await expect(page.getByRole('link', { name: new RegExp(name) }).first()).toContainText('-3,50');

	// the template used last comes first
	await page.goto('/buchungen/neu');
	await expect(page.getByTestId('template-chips').getByRole('button').first()).toContainText(name);

	// a booking can be turned into a template
	await page.goto(`/buchungen?q=${encodeURIComponent(name)}`);
	await page
		.getByRole('link', { name: new RegExp(name) })
		.first()
		.click();
	await menu(page, 'Als Vorlage speichern');
	await expect(toast(page)).toContainText('Gespeichert');
	await page.goto('/vorlagen');
	await expect(page.getByRole('link', { name: new RegExp(name) })).toHaveCount(2);
});

test('standing orders: booked on the due day, fixed costs, confirmation mode', async ({
	page
}, info) => {
	const name = `Fitnessstudio ${info.project.name}`;
	await page.goto('/dauerauftraege/neu');
	await page.getByLabel('Name').fill(name);
	await page.getByLabel('Betrag').fill('29,90');
	await pick(page, 'Kategorie', 'Freizeit');
	await page.getByLabel('Das ist ein Abo').check();
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/dauerauftraege');

	// due today → already booked
	await expect(page.getByRole('link', { name: new RegExp(name) })).toContainText('monatlich');
	await expect(page.getByRole('region', { name: 'Abos' })).toContainText(name);
	await expect(page.getByTestId('fixed-monthly')).not.toHaveText(/^0,00/);
	await page.screenshot({ path: info.outputPath('dauerauftraege.png'), fullPage: true });
	await page.goto(`/buchungen?q=${encodeURIComponent(name)}`);
	await expect(page.getByRole('link', { name: new RegExp(name) })).toContainText('-29,90');

	// with automatic booking switched off, a due order waits for confirmation
	const waiting = `Zeitschrift ${info.project.name}`;
	await page.goto('/einstellungen');
	await page.getByLabel('Daueraufträge automatisch buchen').uncheck();
	await expect(toast(page)).toContainText('Gespeichert');
	try {
		await page.goto('/dauerauftraege/neu');
		await page.getByLabel('Name').fill(waiting);
		await page.getByLabel('Betrag').fill('7,50');
		await page.getByRole('button', { name: 'Speichern', exact: true }).click();
		const pending = page.getByRole('region', { name: 'Warten auf Bestätigung' });
		await expect(pending).toContainText(waiting);
		await page.goto(`/buchungen?q=${encodeURIComponent(waiting)}`);
		await expect(page.getByRole('heading', { name: 'Nichts gefunden' })).toBeVisible();

		await page.goto('/dauerauftraege');
		await pending.getByRole('button', { name: new RegExp(waiting) }).click();
		await confirm(page, 'Jetzt buchen');
		await expect(toast(page)).toContainText('Gebucht');
		await page.goto(`/buchungen?q=${encodeURIComponent(waiting)}`);
		await expect(page.getByRole('link', { name: new RegExp(waiting) })).toContainText('-7,50');
	} finally {
		await page.goto('/einstellungen');
		await page.getByLabel('Daueraufträge automatisch buchen').check();
		await expect(toast(page)).toContainText('Gespeichert');
	}
});

test('budgets: progress, warning colour, exception for one month', async ({ page }, info) => {
	const category = `Hobby ${info.project.name}`;
	await createCategory(page, category);

	await page.goto('/budgets');
	await page.getByRole('button', { name: 'Budget anlegen' }).click();
	const sheet = page.getByTestId('form-sheet');
	await pick(page, 'Kategorie', category);
	await sheet.getByLabel('Betrag pro Monat').fill('100');
	await sheet.getByRole('button', { name: 'Budget anlegen' }).click();
	await expect(sheet).toHaveCount(0);
	const row = page.getByTestId('budget-row').filter({ hasText: category });
	await expect(row).toContainText('0,00 von 100,00 €');
	await expect(row.getByRole('progressbar')).toHaveAttribute('data-level', 'ok');

	// 85 € of 100 € → warning from 80 %
	await book(page, '85', category, `Bastelladen ${info.project.name}`);
	await page.goto('/budgets');
	await expect(row).toContainText('85,00 von 100,00 €');
	await expect(row).toContainText('15,00 € übrig');
	await expect(row.getByRole('progressbar')).toHaveAttribute('data-level', 'warn');

	// the overview shows the same budget as a ring
	await page.goto('/');
	await expect(
		page.getByTestId('budget-ring').and(page.getByRole('link', { name: new RegExp(category) }))
	).toHaveAttribute('data-level', 'warn');

	// 20 € more → over budget
	await book(page, '20', category, `Bastelladen ${info.project.name}`);
	await page.goto('/budgets');
	await expect(row.getByRole('progressbar')).toHaveAttribute('data-level', 'over');
	await expect(row).toContainText('5,00 € zu viel');
	await page.screenshot({ path: info.outputPath('budgets.png'), fullPage: true });

	// exception: 200 € only this month
	await row.click();
	await sheet.getByLabel('Betrag in diesem Monat').fill('200');
	await sheet.getByRole('button', { name: 'Ausnahme speichern' }).click();
	await expect(sheet).toHaveCount(0);
	await expect(row).toContainText('105,00 von 200,00 €');
	await expect(row).toContainText('Ausnahme');
	await expect(row.getByRole('progressbar')).toHaveAttribute('data-level', 'ok');

	// next month uses the normal amount again
	await page.getByRole('link', { name: 'Nächster Monat' }).click();
	await expect(row).toContainText('0,00 von 100,00 €');

	await row.click();
	await menu(page, 'Budget löschen');
	await confirm(page, 'Budget löschen');
	await expect(page.getByTestId('budget-row').filter({ hasText: category })).toHaveCount(0);
});

test('payees: list with counts, merge two spellings into one', async ({ page }, info) => {
	const suffix = info.project.name;
	const keep = `McDonald's ${suffix}`;
	const typo = `McDonalds ${suffix}`;
	await book(page, '6,50', 'Lebensmittel', keep);
	await book(page, '7,99', 'Lebensmittel', keep);
	await book(page, '8,49', 'Lebensmittel', typo);

	await page.goto('/mehr');
	await page
		.getByRole('navigation', { name: 'Weitere Bereiche' })
		.getByRole('link', { name: 'Empfänger' })
		.click();
	await expect(page).toHaveURL('/empfaenger');
	const keepRow = page.getByTestId('payee-row').filter({ hasText: keep });
	const typoRow = page.getByTestId('payee-row').filter({ hasText: typo });
	await expect(keepRow).toContainText('2 Buchungen');
	await expect(typoRow).toContainText('1 Buchung');

	const merge = page.getByTestId('merge-payees');
	await expect(merge).toBeDisabled();
	await typoRow.click();
	await keepRow.click();
	await expect(keepRow.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
	await expect(merge).toBeEnabled();
	await expect(merge).toContainText('2 zusammenführen');
	await page.screenshot({ path: info.outputPath('empfaenger.png') });

	await merge.click();
	const sheet = page.getByTestId('action-sheet');
	await expect(sheet).toContainText('Welcher Name soll bleiben?');
	await expect(sheet).toContainText('3 Buchungen');
	// the name with the most bookings is offered first
	await expect(sheet.getByRole('button', { name: /McDonald/ }).first()).toHaveText(keep);
	await sheet.getByRole('button', { name: keep, exact: true }).click();

	await expect(toast(page)).toContainText('1 Buchung geändert');
	await expect(typoRow).toHaveCount(0);
	await expect(keepRow).toContainText('3 Buchungen');
	await expect(merge).toBeDisabled();

	// every affected booking now has the kept name
	await page.goto(`/buchungen?q=${encodeURIComponent(suffix)}`);
	await expect(page.getByRole('link', { name: new RegExp(typo) })).toHaveCount(0);
	await expect(
		page.getByRole('link', { name: new RegExp(keep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
	).toHaveCount(3);
});

test('standing order: account, category and "Wie oft" open sheets, no dropdown arrows', async ({
	page
}) => {
	await page.goto('/dauerauftraege/neu');
	for (const label of ['Konto', 'Kategorie', 'Wie oft']) {
		const picker = page.locator(`[data-picker="${label}"]`);
		await expect(picker, label).toBeVisible();
		// no arrow at the right end of the row (an icon badge at the left of the value is fine)
		const arrows = await picker.evaluate((button) => {
			const right = button.getBoundingClientRect().right;
			return [...button.querySelectorAll('svg')].filter(
				(svg) => right - svg.getBoundingClientRect().right < 48
			).length;
		});
		expect(arrows, label).toBe(0);
	}
	await expect(page.locator('select')).toHaveCount(0);
	await page.locator('[data-picker="Wie oft"]').click();
	await expect(page.getByRole('dialog').last()).toBeVisible();
});

test('standing orders: a planned price, fixed costs and the budget', async ({ page }, info) => {
	const category = `Serien ${info.project.name}`;
	const name = `Filmdienst ${info.project.name}`;
	await createCategory(page, category);
	await page.goto('/dauerauftraege/neu');
	await page.getByLabel('Name').fill(name);
	await page.getByLabel('Betrag').fill('13,99');
	await pick(page, 'Kategorie', category);
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/dauerauftraege');

	// from the standing order to its amounts, "+" opens the form with the next booking
	const row = page.getByRole('link', { name: new RegExp(name) });
	await row.click();
	const sheet = page.getByTestId('form-sheet');
	await sheet.getByTestId('planned-amount').getByRole('link').click();
	await expect(page).toHaveURL(/\/betraege$/);
	await expect(page.getByTestId('amount-now')).toContainText('13,99');
	await expect(page.getByTestId('amount-year')).toContainText('167,88');
	await page.getByRole('button', { name: 'Neuer Betrag' }).click();
	await expect(sheet.getByText(/ist die erste mit dem neuen Betrag/)).toBeVisible();
	await sheet.getByLabel('Betrag', { exact: true }).fill('15,99');
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(sheet).toHaveCount(0);
	const list = page.getByTestId('amount-changes');
	await expect(list.getByRole('link')).toContainText('geplant');
	await expect(list.getByRole('link')).toContainText('15,99');
	// this month 13,99 € is booked already: the next twelve runs cost 15,99 €
	await expect(page.getByTestId('amount-year')).toContainText('191,88');
	await expect(page.getByTestId('amount-now')).toContainText('13,99');

	await page.goto('/dauerauftraege');
	await expect(row).toContainText('15,99');
	await expect(page.getByTestId('fixed-planned')).toBeVisible();

	// the budget sees it coming
	await page.goto('/budgets/neu');
	await pick(page, 'Kategorie', category);
	await page.getByLabel('Betrag pro Monat').fill('15');
	await page.getByRole('button', { name: 'Budget anlegen' }).click();
	await expect(page).toHaveURL(/\/budgets/);
	await page.getByTestId('budget-row').filter({ hasText: category }).click();
	const orders = page.getByTestId('budget-orders');
	await expect(orders).toContainText('13,99');
	await expect(orders).toContainText('15,99');
	await expect(page.getByText(/kosten sie allein schon mehr als dein Budget/)).toBeVisible();

	// correct and remove the planned amount again
	await orders.getByRole('link', { name: new RegExp(name) }).click();
	await list.getByRole('link').click();
	await sheet.getByLabel('Betrag', { exact: true }).fill('12,99');
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(list.getByRole('link')).toContainText('12,99');
	await list.getByRole('link').click();
	await menu(page, 'Betrag löschen');
	await confirm(page, 'Löschen');
	await expect(list.getByRole('link')).toHaveCount(0);
	await expect(list).toContainText('Aktueller Betrag');
});
