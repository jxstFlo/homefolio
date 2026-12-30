import { expect, test } from './test.ts';
import { pick } from './helpers.ts';
import type { Locator, Page } from '@playwright/test';

/** Drags a reorder handle to the vertical middle of `target` (finger or mouse – pointer events). */
async function drag(page: Page, handle: Locator, target: Locator) {
	// above the tab bar, wherever the list ends
	await handle.evaluate((el) => el.scrollIntoView({ block: 'center' }));
	const from = (await handle.boundingBox())!;
	const to = (await target.boundingBox())!;
	const x = from.x + from.width / 2;
	const y = to.y + to.height * 0.15;
	await page.mouse.move(x, from.y + from.height / 2);
	await page.mouse.down();
	await page.mouse.move(x, y, { steps: 12 });
	await page.mouse.up();
}

test('accounts: "Bearbeiten" sorts banks and accounts; the order applies everywhere', async ({
	page
}, info) => {
	const bank = `Sortierbank ${info.project.name}`;
	const first = `Sort A ${info.project.name}`;
	const second = `Sort B ${info.project.name}`;

	await page.goto('/konten/banken/neu');
	await page.getByLabel('Name').fill(bank);
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/konten');
	for (const name of [first, second]) {
		await page.goto('/konten/neu');
		await page.getByLabel('Name').fill(name);
		await pick(page, 'Bank', bank);
		await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
		await expect(page).toHaveURL('/konten');
	}

	await page.getByTestId('edit-order').click();
	await expect(page.getByTestId('edit-order')).toHaveText('Fertig');
	const groups = page.getByTestId('reorder-group');
	const ours = groups.filter({ hasText: bank });
	const rows = ours.locator('li');
	await expect(rows).toHaveText([new RegExp(first), new RegExp(second)]);

	// account B above account A
	const saved = page.waitForResponse((r) => r.url().endsWith('/api/accounts/order'));
	await drag(
		page,
		ours.getByRole('button', { name: `„${second}“ verschieben` }),
		rows.filter({ hasText: first })
	);
	expect((await saved).status()).toBe(200);
	await expect(rows).toHaveText([new RegExp(second), new RegExp(first)]);

	// our bank to the top – with the arrow keys on its handle (accessible way, any screen size)
	const bankHandle = ours.getByRole('button', { name: `Bank „${bank}“ verschieben` });
	await bankHandle.focus();
	while (!(await groups.first().textContent())?.includes(bank)) {
		const savedBank = page.waitForResponse((r) => r.url().endsWith('/api/accounts/order'));
		await page.keyboard.press('ArrowUp');
		expect((await savedBank).status()).toBe(200);
		await expect(bankHandle).toBeFocused();
	}
	await expect(groups.first()).toContainText(bank);
	await page.screenshot({ path: info.outputPath('konten-bearbeiten.png'), fullPage: true });

	await page.getByTestId('edit-order').click();
	await expect(page.getByTestId('edit-order')).toHaveText('Bearbeiten');

	// account list
	await page.goto('/konten');
	await expect(page.getByTestId('bank-group').first()).toContainText(bank);
	const links = page.getByTestId('bank-group').first().getByRole('link');
	await expect(links.nth(0)).toContainText(second);
	await expect(links.nth(1)).toContainText(first);

	// choice in the booking form
	await page.goto('/buchungen/neu');
	await page.getByRole('button', { name: 'Eingabe schließen' }).click();
	await page.getByLabel('Konto', { exact: true }).last().click();
	const tiles = page.getByTestId('account-tiles').getByRole('button');
	await expect(tiles.nth(0)).toHaveText(second);
	await expect(tiles.nth(1)).toHaveText(first);

	// the other tests expect the first bank from the setup on top again
	await page.goto('/konten');
	await page.getByTestId('edit-order').click();
	await bankHandle.focus();
	const banksWithHandle = groups.filter({ has: page.getByRole('button', { name: /^Bank / }) });
	while (!(await banksWithHandle.last().textContent())?.includes(bank)) {
		const savedBank = page.waitForResponse((r) => r.url().endsWith('/api/accounts/order'));
		await page.keyboard.press('ArrowDown');
		expect((await savedBank).status()).toBe(200);
		await expect(bankHandle).toBeFocused();
	}
	await page.getByTestId('edit-order').click();
});

test('accounts: the group "Ohne Bank" can be moved like a bank', async ({ page }, info) => {
	const cash = `Kasse ${info.project.name}`;
	await page.goto('/konten/neu');
	await page.getByLabel('Name').fill(cash);
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page).toHaveURL(/\/konten(\?ok=1)?$/);
	await page.waitForLoadState('networkidle');

	// the bar: "Bearbeiten" is its own capsule, as high as the icon buttons
	const edit = page.getByTestId('edit-order');
	const editBox = (await edit.locator('..').boundingBox())!;
	const iconsBox = (await page.getByTestId('navbar-actions').boundingBox())!;
	expect(Math.abs(editBox.height - iconsBox.height)).toBeLessThanOrEqual(2);
	expect(editBox.x + editBox.width).toBeLessThan(iconsBox.x);

	await edit.click();
	await expect(edit).toHaveText('Fertig');
	await expect(page.getByTestId('privacy-toggle')).toHaveCount(0);
	const groups = page.getByTestId('reorder-group');
	const handle = page.getByRole('button', { name: '„Ohne Bank“ verschieben' });
	await expect(handle).toBeVisible();
	await handle.focus();
	while (!(await groups.first().textContent())?.includes('Ohne Bank')) {
		const saved = page.waitForResponse((r) => r.url().endsWith('/api/accounts/order'));
		await page.keyboard.press('ArrowUp');
		expect((await saved).status()).toBe(200);
		await expect(handle).toBeFocused();
	}
	await page.screenshot({ path: info.outputPath('ohne-bank-oben.png') });
	await edit.click();
	await expect(edit).toHaveText('Bearbeiten');
	await page.waitForLoadState('networkidle');

	// kept after reloading, in the list and in the booking form
	await page.goto('/konten');
	await expect(page.getByTestId('bank-group').first()).toContainText('Ohne Bank');
	await page.goto('/buchungen/neu');
	await page.getByRole('button', { name: 'Eingabe schließen' }).click();
	await page.getByLabel('Konto', { exact: true }).last().click();
	const firstTile = await page
		.getByTestId('account-tiles')
		.getByRole('button')
		.first()
		.textContent();
	await page.goto('/konten');
	const firstAccount = await page
		.getByTestId('bank-group')
		.first()
		.getByRole('link')
		.first()
		.textContent();
	expect(firstAccount).toContain(firstTile?.trim() ?? '–');

	// back to the end for the other tests
	await page.getByTestId('edit-order').click();
	await handle.focus();
	while (!(await groups.last().textContent())?.includes('Ohne Bank')) {
		const saved = page.waitForResponse((r) => r.url().endsWith('/api/accounts/order'));
		await page.keyboard.press('ArrowDown');
		expect((await saved).status()).toBe(200);
		await expect(handle).toBeFocused();
	}
	await page.getByTestId('edit-order').click();
});
