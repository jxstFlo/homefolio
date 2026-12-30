import type { Page } from '@playwright/test';
import { expect, test } from './test.ts';
import { confirm, menu, pick, toast } from './helpers.ts';

// "zz-": the overview has accounts, budgets and a depot by now.

const headings = (page: Page) =>
	page.locator('#inhalt').getByRole('heading', { level: 2 }).allTextContents();

async function edit(page: Page) {
	await page.getByRole('button', { name: 'Übersicht bearbeiten' }).click();
	const sheet = page.getByTestId('form-sheet');
	await expect(sheet.getByTestId('home-blocks')).toBeVisible();
	// While it slides in, the sheet is still hidden for roles: `switches.all()` would find nothing.
	await expect(sheet.getByRole('button', { name: 'Speichern' })).toBeVisible();
	return sheet;
}

test('overview: change the order, hide parts and choose the budgets', async ({ page }) => {
	// one budget of its own
	await page.goto('/budgets/neu');
	await pick(page, 'Kategorie', 'Lebensmittel');
	await page.getByLabel('Betrag pro Monat').fill('300');
	await page.getByRole('button', { name: 'Budget anlegen', exact: true }).click();
	await expect(page).toHaveURL(/\/budgets(\?|$)/);

	await page.goto('/');
	const before = (await headings(page)).map((text) => text.trim());
	expect(before).toEqual(['Budgets', 'Auf einen Blick', 'Zuletzt', 'Demnächst']);
	const rings = page.getByTestId('budget-ring');
	const count = await rings.count();
	expect(count).toBeGreaterThan(0);

	try {
		// "Demnächst" to the top, the depot away
		let sheet = await edit(page);
		const handle = sheet.getByRole('button', { name: '„Demnächst“ verschieben' });
		await handle.focus();
		for (let i = 0; i < 4; i++) {
			await page.keyboard.press('ArrowUp');
			await expect(handle).toBeFocused();
		}
		await expect(sheet.getByTestId('home-blocks').getByRole('listitem').first()).toContainText(
			'Demnächst'
		);
		await sheet.getByRole('switch', { name: 'Depot' }).uncheck();
		await sheet.getByRole('button', { name: 'Speichern' }).click();
		await expect(sheet).toHaveCount(0);
		await expect(toast(page)).toContainText('Gespeichert');
		await expect.poll(async () => (await headings(page))[0]?.trim()).toBe('Demnächst');
		await expect(page.getByTestId('depot-value')).toHaveCount(0);
		await expect(page.getByTestId('month-expenses')).toBeVisible();

		// kept after a reload; without a chosen budget the part disappears
		await page.reload();
		await expect(page.getByTestId('depot-value')).toHaveCount(0);
		sheet = await edit(page);
		const switches = sheet.getByTestId('home-budgets').getByRole('switch');
		for (const item of await switches.all()) await item.uncheck();
		await sheet.getByRole('button', { name: 'Speichern' }).click();
		await expect(sheet).toHaveCount(0);
		await expect(rings).toHaveCount(0);

		// exactly the chosen one
		sheet = await edit(page);
		await switches.first().check();
		await sheet.getByRole('button', { name: 'Speichern' }).click();
		await expect(sheet).toHaveCount(0);
		await expect(rings).toHaveCount(1);
	} finally {
		// back to the usual order for the other tests
		await page.goto('/uebersicht');
		const handle = page.getByRole('button', { name: '„Demnächst“ verschieben' });
		await handle.focus();
		for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
		for (const item of await page.getByRole('switch').all()) await item.check();
		await page.getByRole('button', { name: 'Speichern' }).click();
		await expect(page.getByTestId('depot-value')).toBeVisible();
	}
	expect((await headings(page)).map((text) => text.trim())).toEqual(before);
	expect(await rings.count()).toBeGreaterThanOrEqual(count);

	await page.goto('/budgets');
	await page
		.getByTestId('budget-row')
		.filter({ hasText: 'Lebensmittel' })
		.getByRole('link')
		.or(page.getByTestId('budget-row').filter({ hasText: 'Lebensmittel' }))
		.first()
		.click();
	await menu(page, 'Budget löschen');
	await confirm(page, 'Budget löschen');
	await expect(toast(page)).toBeVisible();
});
