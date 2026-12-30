import { type Locator } from '@playwright/test';
import { expect, test } from './test.ts';
import { menu, pick, pickerValue, readableAmounts } from './helpers.ts';

const isHidden = (locator: Locator) =>
	locator.evaluate((element) => getComputedStyle(element).color === 'rgba(0, 0, 0, 0)');

test('privacy mode hides all amounts except in the bookings', async ({ page }) => {
	await page.goto('/');
	const netWorth = page.getByTestId('net-worth').locator('.amount');
	expect(await isHidden(netWorth)).toBe(false);

	await page.getByTestId('privacy-toggle').click();
	try {
		await expect(page.locator('html')).toHaveAttribute('data-privacy', 'on');
		expect(await isHidden(netWorth)).toBe(true);
		expect(
			await netWorth.evaluate((element) => getComputedStyle(element, '::after').content)
		).toContain('•');
		await expect(page.getByTestId('privacy-toggle')).toHaveAttribute('aria-pressed', 'true');
		// the graph stays readable, it shows no numbers of its own
		const chart = page.getByRole('region', { name: 'Nettovermögen' }).getByTestId('chart');
		await expect(chart).toHaveCSS('filter', 'none');
		await expect(chart).toHaveAttribute('data-ready', 'true');
		const box = (await chart.boundingBox())!;
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await expect(chart).toContainText('•••');
		await expect(chart).not.toContainText('€');

		// remembered on this device: still hidden after a reload and on other pages
		await page.reload();
		await expect(page.locator('html')).toHaveAttribute('data-privacy', 'on');
		expect(await isHidden(page.getByTestId('net-worth').locator('.amount'))).toBe(true);
		// the recent bookings on the overview stay readable
		const recent = page.getByRole('region', { name: 'Zuletzt' }).locator('.amount').first();
		await expect(recent).toBeVisible();
		expect(await isHidden(recent)).toBe(false);
		await page.goto('/konten');
		for (const amount of await page.locator('main .amount').all())
			expect(await isHidden(amount)).toBe(true);
		// also the bookings on the page of one account
		await page
			.getByRole('link', { name: /Girokonto/ })
			.first()
			.click();
		await expect(page.getByRole('heading', { name: 'Letzte Buchungen' })).toBeVisible();
		for (const amount of await page.locator('main .amount').all())
			expect(await isHidden(amount)).toBe(true);

		// also where a real amount is only suggested in an empty field
		await page.goto(`${new URL(page.url()).pathname}/abgleichen`);
		await expect(page.getByLabel('Echter Kontostand')).toHaveAttribute('placeholder', /\d,\d\d/);
		expect(await readableAmounts(page)).toEqual([]);
		await page.goto('/budgets');
		await page.goto(
			(await page.locator('main a[href^="/budgets/"]').first().getAttribute('href'))!
		);
		await expect(page.getByLabel('Betrag in diesem Monat')).toBeVisible();
		expect(await readableAmounts(page)).toEqual([]);

		// the bookings keep their amounts
		await page.goto('/buchungen');
		const bookingAmount = page.getByTestId('transaction-list').locator('a .amount').first();
		await expect(bookingAmount).toBeVisible();
		expect(await isHidden(bookingAmount)).toBe(false);
		// … but not what is available on the day
		expect(await isHidden(page.getByTestId('day-available').first())).toBe(true);
	} finally {
		await page.goto('/');
		if ((await page.locator('html').getAttribute('data-privacy')) === 'on') {
			await page.getByTestId('privacy-toggle').click();
		}
	}
	await expect(page.locator('html')).toHaveAttribute('data-privacy', 'off');
	expect(await isHidden(page.getByTestId('net-worth').locator('.amount'))).toBe(false);
});

test('credit card: the open amount is debited automatically on the chosen day', async ({
	page
}, info) => {
	const card = `Kreditkarte ${info.project.name}`;
	const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });
	const day = String(Number(today.slice(8, 10)));

	await page.goto('/konten/neu');
	await page.getByLabel('Name', { exact: true }).fill(card);
	await pick(page, 'Kontoart', 'Kreditkarte');
	// 250,00 € were already open before today
	await page.getByLabel('Startsaldo').fill('-250,00');
	await page.getByLabel('Startdatum').fill('2026-01-01');

	// a day without an account to debit is refused
	await page.getByLabel('Abbuchungstag im Monat').fill(day);
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page.getByRole('alert').first()).toContainText('von dem abgebucht wird');
	await pick(page, 'Abbuchen von', 'Girokonto');
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page).toHaveURL('/konten');

	// today is the settlement day: the card is balanced from the Girokonto right away
	await expect(page.getByRole('link', { name: new RegExp(card) })).toContainText('0,00');
	await page.goto(`/buchungen?q=${encodeURIComponent(`Kreditkartenabrechnung ${card}`)}`);
	const row = page.getByTestId('transaction-list').getByRole('link');
	await expect(row).toHaveCount(1);
	await expect(row).toContainText(`Girokonto → ${card}`);
	await expect(row).toContainText('-250,00');

	// the next debit is planned for next month
	await page.goto('/konten');
	await page.getByRole('link', { name: new RegExp(card) }).click();
	await expect(page.getByTestId('next-settlement')).toHaveText(/\d{2}\.\d{2}\.\d{4}/);
	await menu(page, 'Bearbeiten');
	await expect(page.getByLabel('Abbuchungstag im Monat')).toHaveValue(day);
	await expect(page.getByTestId('form-sheet').getByTestId('next-settlement')).toContainText(
		'Nächste Abbuchung am'
	);
});

test('Tagesgeld and Festgeld: an interest rate can be set', async ({ page }, info) => {
	const savings = `Zins-Tagesgeld ${info.project.name}`;
	await page.goto('/konten/neu');
	await page.getByLabel('Name', { exact: true }).fill(savings);
	await pick(page, 'Kontoart', 'Tagesgeld');
	await page.getByLabel('Startsaldo').fill('5.000,00');
	await page.getByLabel('Zinssatz in % pro Jahr').fill('abc');
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page.getByRole('alert').first()).toContainText('Zinssatz');
	await page.getByLabel('Zinssatz in % pro Jahr').fill('2,5');
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page).toHaveURL('/konten');

	await page.getByRole('link', { name: new RegExp(savings) }).click();
	await expect(page.getByTestId('next-interest')).toHaveText(/^01\.\d{2}\.\d{4}$/);
	await menu(page, 'Bearbeiten');
	const sheet = page.getByTestId('form-sheet');
	await expect(sheet.getByRole('link', { name: /Zinssatz/ })).toContainText(/2,50\s%/);
	await expect(sheet.getByTestId('next-interest')).toHaveText(
		/Nächste Gutschrift am 01\.\d{2}\.\d{4}\./
	);
	await expect(sheet.getByText('am 1. jedes Monats')).toBeVisible();

	// Festgeld is paid yearly; other account types have no interest field
	await pick(page, 'Kontoart', 'Festgeld');
	await expect(sheet.getByText('einmal im Jahr am Jahrestag')).toBeVisible();
	await pick(page, 'Kontoart', 'Girokonto');
	await expect(sheet.getByText('Zinssatz')).toHaveCount(0);
	await expect(pickerValue(page, 'Kontoart')).toContainText('Girokonto');
});
