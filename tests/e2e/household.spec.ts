import { type Page } from '@playwright/test';
import { expect, test } from './test.ts';
import {
	chooseAccount,
	chooseCategory,
	confirm,
	euro,
	menu,
	pick,
	pickerValue,
	toast
} from './helpers.ts';

// Both projects (mobile, desktop) share one database, so every test uses its own names
// and compares balances before/after instead of expecting absolute numbers.

async function balanceOf(page: Page, account: string): Promise<number> {
	await page.goto('/konten');
	const row = page.getByRole('link', { name: new RegExp(account) }).first();
	return euro(await row.locator('.amount').textContent());
}

async function typeAmount(page: Page, amount: string, mobile: boolean) {
	if (mobile) {
		for (const char of amount) {
			await page.getByRole('button', { name: char === ',' ? 'Komma' : char, exact: true }).click();
		}
	} else {
		await page.getByLabel('Betrag').fill(amount);
	}
}

test('quick entry: amount, category tile, save – and the balance follows', async ({
	page
}, info) => {
	const mobile = info.project.name === 'mobile';
	const payee = `Supermarkt ${info.project.name}`;
	const before = await balanceOf(page, 'Girokonto');

	await page.goto('/buchungen/neu');
	await typeAmount(page, '49,90', mobile);
	await expect(page.getByLabel('Betrag')).toHaveValue('49,90');
	await chooseCategory(page, 'Lebensmittel');
	await page.getByLabel('Empfänger').fill(payee);
	if (mobile)
		await page.screenshot({ path: info.outputPath('schnellerfassung.png'), fullPage: true });
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();

	await expect(page).toHaveURL('/buchungen');
	await expect(toast(page)).toContainText('Buchung gespeichert');
	const row = page.getByRole('link', { name: new RegExp(payee) });
	await expect(row).toContainText('Lebensmittel · Girokonto');
	await expect(row).toContainText('-49,90');
	await expect(page.getByRole('heading', { name: 'Heute' })).toBeVisible();
	await page.screenshot({ path: info.outputPath('buchungen.png'), fullPage: true });

	expect(await balanceOf(page, 'Girokonto')).toBe(before - 4990);
});

test('payee suggestions prefill category and amount', async ({ page }, info) => {
	const payee = `Bäckerei ${info.project.name}`;
	await page.goto('/buchungen/neu');
	await page.getByLabel('Betrag').fill('3,50');
	await chooseCategory(page, 'Freizeit');
	await page.getByLabel('Empfänger').fill(payee);
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/buchungen');

	await page.goto('/buchungen/neu');
	await page.getByLabel('Empfänger').pressSequentially(payee.slice(0, 6).toLowerCase());
	const suggestion = page
		.getByTestId('payee-suggestions')
		.getByRole('button', { name: new RegExp(payee) });
	// name, category and last amount
	await expect(suggestion).toContainText('Freizeit');
	await expect(suggestion).toContainText('3,50');
	await suggestion.click();
	await expect(page.getByLabel('Empfänger')).toHaveValue(payee);
	await expect(page.getByLabel('Betrag')).toHaveValue('3,50');
	await expect(page.getByTestId('category-value')).toHaveText('Freizeit');
	await expect(page.getByTestId('last-amount')).toHaveCount(0);

	// an amount typed before stays; the last amount is offered as a chip
	await page.goto('/buchungen/neu');
	await page.getByLabel('Betrag').fill('5');
	await page.getByLabel('Empfänger').pressSequentially(payee.slice(0, 6));
	await page
		.getByTestId('payee-suggestions')
		.getByRole('button', { name: new RegExp(payee) })
		.click();
	await expect(page.getByLabel('Betrag')).toHaveValue('5');
	await page.getByTestId('last-amount').click();
	await expect(page.getByLabel('Betrag')).toHaveValue('3,50');
	await expect(page.getByTestId('last-amount')).toHaveCount(0);
});

test('booking form: OK without amount, Enter in a text field does not save', async ({
	page
}, info) => {
	await page.goto('/buchungen/neu');
	// OK with no amount stays on the calculator and says what is missing
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await expect(page.getByTestId('amount-pad')).toBeVisible();
	await expect(page.getByRole('alert').filter({ hasText: 'Betrag' }).first()).toBeVisible();
	// the hint disappears as soon as an amount is typed
	await page.getByRole('button', { name: '7', exact: true }).click();
	await expect(page.getByRole('alert').filter({ hasText: 'Betrag' })).toHaveCount(0);

	// "Return" on the keyboard closes it instead of sending the form
	await page.getByLabel('Empfänger').fill(`Enter ${info.project.name}`);
	await page.getByLabel('Empfänger').press('Enter');
	await expect(page.getByLabel('Empfänger')).not.toBeFocused();
	await expect(page).toHaveURL('/buchungen/neu');
	await expect(toast(page)).toHaveCount(0);
});

test('calculator, "Weiter" for the next booking and "Wiederholen"', async ({ page }, info) => {
	const payee = `Rechner ${info.project.name}`;
	await page.goto('/buchungen/neu');
	await expect(page.getByTestId('amount-pad')).toBeVisible();
	await page.getByLabel('Betrag').fill('12,50+3');
	await expect(page.getByTestId('amount-result')).toHaveText('= 15,50 €');
	// OK calculates and moves on to the category
	await page.getByLabel('Betrag').press('Enter');
	await expect(page.getByLabel('Betrag')).toHaveValue('15,50');
	await chooseCategory(page, 'Freizeit');
	await page.getByLabel('Empfänger').fill(payee);
	await page.getByRole('button', { name: 'Weiter', exact: true }).click();

	// saved, and the form is ready for the next booking
	await expect(toast(page)).toContainText('Gespeichert');
	await expect(page).toHaveURL('/buchungen/neu');
	await expect(page.getByLabel('Betrag')).toHaveValue('');
	await expect(page.getByLabel('Empfänger')).toHaveValue('');
	await page.getByLabel('Betrag').fill('2×4');
	await chooseCategory(page, 'Freizeit');
	await page.getByLabel('Empfänger').fill(`${payee} 2`);
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/buchungen');
	await expect(page.getByRole('link', { name: new RegExp(`${payee} 2`) })).toContainText('-8,00');
	await expect(page.getByRole('link', { name: new RegExp(payee) })).toHaveCount(2);

	// "Wiederholen" turns the details into a new standing order
	await page.goto('/buchungen/neu');
	await page.getByLabel('Betrag').fill('9,99');
	await chooseCategory(page, 'Freizeit');
	await page.getByLabel('Empfänger').fill(`Streaming ${info.project.name}`);
	await page.getByRole('button', { name: 'Wiederholen' }).click();
	await expect(page).toHaveURL(/\/dauerauftraege\/neu\?/);
	await expect(page.getByLabel('Name')).toHaveValue(`Streaming ${info.project.name}`);
	await expect(page.getByLabel('Betrag')).toHaveValue('9,99');
	await expect(pickerValue(page, 'Kategorie')).toContainText('Freizeit');
});

test('edit, duplicate and delete a booking (with undo)', async ({ page }, info) => {
	const payee = `Kino ${info.project.name}`;
	await page.goto('/buchungen/neu');
	await page.getByLabel('Betrag').fill('12');
	await chooseCategory(page, 'Freizeit');
	await page.getByLabel('Empfänger').fill(payee);
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();

	// edit: the row opens the booking in a sheet
	await page.getByRole('link', { name: new RegExp(payee) }).click();
	const sheet = page.getByTestId('form-sheet');
	await expect(sheet.getByTestId('sheet-title')).toHaveText('Buchung');
	await expect(sheet.getByLabel('Betrag')).toHaveValue('12,00');
	await sheet.getByLabel('Betrag').fill('14,50');
	await sheet.getByLabel('Notiz').fill('mit Popcorn');
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(sheet).toHaveCount(0);
	await expect(page.getByRole('link', { name: new RegExp(payee) })).toContainText('-14,50');

	// duplicate (from the "⋯" menu of the booking)
	await page.getByRole('link', { name: new RegExp(payee) }).click();
	await menu(page, 'Duplizieren');
	await expect(sheet.getByTestId('sheet-title')).toHaveText('Buchung duplizieren');
	await expect(sheet.getByLabel('Betrag')).toHaveValue('14,50');
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByRole('link', { name: new RegExp(payee) })).toHaveCount(2);

	// delete + undo
	await page
		.getByRole('link', { name: new RegExp(payee) })
		.first()
		.click();
	await menu(page, 'Buchung löschen');
	await confirm(page, 'Löschen');
	await expect(toast(page)).toContainText('Buchung gelöscht');
	await expect(page.getByRole('link', { name: new RegExp(payee) })).toHaveCount(1);
	await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
	await expect(toast(page)).toContainText('Buchung wiederhergestellt');
	await expect(page.getByRole('link', { name: new RegExp(payee) })).toHaveCount(2);
});

test('accounts: new bank and account, transfer, reconcile, archive', async ({ page }, info) => {
	const bank = `Testbank ${info.project.name}`;
	const account = `Tagesgeld ${info.project.name}`;

	await page.goto('/konten/banken/neu');
	await page.getByLabel('Name').fill(bank);
	await page.getByLabel('Kürzel').fill('TB');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/konten');
	await expect(page.getByTestId('bank-group').filter({ hasText: bank })).toBeVisible();

	await page.goto('/konten/neu');
	await page.getByLabel('Name').fill(account);
	await pick(page, 'Bank', bank);
	await pick(page, 'Kontoart', 'Tagesgeld');
	await page.getByLabel('Startsaldo').fill('5.000,00');
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page).toHaveURL('/konten');
	const group = page.getByTestId('bank-group').filter({ hasText: bank });
	await expect(group.getByRole('link', { name: new RegExp(account) })).toContainText('5.000,00');
	await page.screenshot({ path: info.outputPath('konten.png'), fullPage: true });

	// transfer Giro → Tagesgeld does not change the total
	const giroBefore = await balanceOf(page, 'Girokonto');
	await page.goto('/buchungen/neu');
	await page.getByRole('button', { name: 'Umbuchung' }).click();
	await page.getByLabel('Betrag').fill('200');
	await chooseAccount(page, 'Von Konto', 'Girokonto');
	await chooseAccount(page, 'Auf Konto', account);
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByText(`Girokonto → ${account}`).first()).toBeVisible();
	expect(await balanceOf(page, 'Girokonto')).toBe(giroBefore - 20000);
	expect(await balanceOf(page, account)).toBe(520000);

	// reconcile: the bank app says 5.210,55 € (in the "⋯" menu of the account screen)
	await page.getByRole('link', { name: new RegExp(account) }).click();
	// the list has a "⋯" menu as well
	await expect(page.getByRole('heading', { level: 1, name: account })).toBeVisible();
	await menu(page, 'Saldo abgleichen');
	const sheet = page.getByTestId('form-sheet');
	await sheet.getByLabel('Echter Kontostand').fill('5.210,55');
	await sheet.getByRole('button', { name: 'Abgleichen' }).click();
	await expect(toast(page)).toContainText('Korrektur');
	await expect(page.getByTestId('account-balance')).toHaveText(/5\.210,55/);
	expect(await balanceOf(page, account)).toBe(521055);
	await page.goto(`/buchungen?art=adjustment`);
	await expect(
		page
			.getByTestId('transaction-list')
			.getByRole('link', { name: /Saldo abgeglichen|Korrektur/ })
			.first()
	).toContainText('+10,55');

	// archive: hidden from the list, still selectable to show
	await page.goto('/konten');
	await page.getByRole('link', { name: new RegExp(account) }).click();
	// the list has a "⋯" menu as well
	await expect(page.getByRole('heading', { level: 1, name: account })).toBeVisible();
	await menu(page, 'Archivieren');
	await expect(page).toHaveURL('/konten');
	await expect(page.getByRole('link', { name: new RegExp(account) })).toHaveCount(0);
	await menu(page, 'Archivierte anzeigen');
	await expect(page.getByRole('link', { name: new RegExp(account) })).toContainText('archiviert');
});

test('a new bank can be created right in the account form', async ({ page }, info) => {
	const bank = `Direktbank ${info.project.name}`;
	const account = `Sparkonto ${info.project.name}`;

	// "Konto hinzufügen" is the main action at the bottom of the accounts screen
	await page.goto('/konten');
	await page.getByRole('button', { name: 'Konto hinzufügen' }).click();
	const sheet = page.getByTestId('form-sheet');
	await expect(sheet.getByTestId('sheet-title')).toHaveText('Neues Konto');

	await sheet.getByLabel('Name', { exact: true }).fill(account);
	await pick(page, 'Bank', '+ Neue Bank anlegen …');
	// the name of the new bank is required
	await sheet.getByRole('button', { name: 'Konto anlegen' }).click();
	await expect(sheet.getByRole('alert').first()).toContainText('Namen der Bank');
	await sheet.getByLabel('Name der neuen Bank').fill(bank);
	await page.screenshot({ path: info.outputPath('konto-neue-bank.png') });
	await sheet.getByLabel('Startsaldo').fill('100');
	await sheet.getByRole('button', { name: 'Konto anlegen' }).click();
	await expect(sheet).toHaveCount(0);

	const group = page.getByTestId('bank-group').filter({ hasText: bank });
	await expect(group.getByRole('link', { name: new RegExp(account) })).toContainText('100,00');

	// "+ Konto bei <Bank>" preselects that bank; typing the same bank name again reuses it
	await group.getByRole('link', { name: `Konto bei ${bank}` }).click();
	await expect(pickerValue(page, 'Bank')).toContainText(bank);
	await pick(page, 'Bank', '+ Neue Bank anlegen …');
	await sheet.getByLabel('Name der neuen Bank').fill(bank.toUpperCase());
	await sheet.getByLabel('Name', { exact: true }).fill(`${account} 2`);
	await sheet.getByRole('button', { name: 'Konto anlegen' }).click();
	await expect(sheet).toHaveCount(0);
	await expect(page.getByTestId('bank-group').filter({ hasText: bank })).toHaveCount(1);
	await expect(group.getByRole('link', { name: new RegExp(`${account} 2`) })).toBeVisible();
});

test('search and filter the booking list', async ({ page }, info) => {
	const payee = `Zahnarzt ${info.project.name}`;
	await page.goto('/buchungen/neu');
	await page.getByLabel('Betrag').fill('80');
	await chooseCategory(page, 'Gesundheit');
	await page.getByLabel('Empfänger').fill(payee);
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();

	await page.getByLabel('Suche').fill(payee);
	await page.getByLabel('Suche').press('Enter');
	await expect(page.getByTestId('transaction-list').getByRole('link')).toHaveCount(1);

	// filters live in a sheet; active filters show up as removable chips
	await page.goto('/buchungen');
	await page.getByTestId('filter-button').click();
	await pick(page, 'Kategorie', 'Gesundheit');
	await page.getByRole('button', { name: 'Anwenden' }).click();
	await expect(page.getByRole('link', { name: new RegExp(payee) })).toBeVisible();
	await expect(page.getByRole('link', { name: /Supermarkt/ })).toHaveCount(0);
	await page
		.getByTestId('filter-chips')
		.getByRole('link', { name: /Gesundheit/ })
		.click();
	await expect(page).toHaveURL('/buchungen');

	await page.goto('/buchungen?q=gibt-es-nicht');
	await expect(page.getByRole('heading', { name: 'Nichts gefunden' })).toBeVisible();
});

test('API: the same booking sent twice is booked once', async ({ page, request }) => {
	await page.goto('/konten');
	const href = await page
		.getByTestId('bank-group')
		.getByRole('link', { name: /Girokonto/ })
		.first()
		.getAttribute('href');
	const accountId = href!.split('/').pop()!;
	const id = '01940000-0000-7000-8000-' + Date.now().toString(16).padStart(12, '0');
	const body = {
		id,
		type: 'expense',
		accountId,
		date: '2026-11-14',
		amountCents: 250,
		payee: 'API-Test'
	};

	const first = await request.post('/api/transactions', { data: body });
	expect(first.status()).toBe(201);
	const second = await request.post('/api/transactions', { data: body });
	expect(second.status()).toBe(200);
	expect(await second.json()).toEqual({ id, created: false });

	const invalid = await request.post('/api/transactions', {
		data: { ...body, id: 'x', amountCents: 2.5 }
	});
	expect(invalid.status()).toBe(400);
});
