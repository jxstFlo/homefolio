import type { Page } from '@playwright/test';
import { expect, test } from './test.ts';
import {
	hasHorizontalOverflow,
	percentages,
	pick,
	readableAmounts,
	toast,
	uxAudit
} from './helpers.ts';

// Named "zz-" so it runs late: the depot changes the net worth other tests compare.

async function add(
	page: Page,
	depot: string,
	type: 'Kauf' | 'Einlieferung',
	name: string,
	count: string,
	price: string
) {
	await page.goto('/depot/wertpapiere/neu');
	await page.getByLabel('Name', { exact: true }).fill(name);
	await page.getByLabel('Kurse täglich automatisch abrufen', { exact: true }).uncheck();
	await page.getByRole('button', { name: 'Wertpapier anlegen', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
	await page.getByRole('button', { name: 'Transaktion erfassen' }).click();
	const sheet = page.getByTestId('form-sheet');
	await pick(page, 'Art', type);
	await pick(page, 'Depot', depot);
	await sheet.getByLabel('Stück', { exact: true }).fill(count);
	await sheet.getByLabel('Kurs in €', { exact: true }).fill(price);
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(sheet).toHaveCount(0);
	await expect(page.getByTestId('trade-list')).toContainText(type);
	await expect(page).toHaveURL(/\/depot\/wertpapiere\/[0-9a-f-]{36}$/);
	return page.url();
}

test('rebalancing: goals, purchases for a deposit, sales, missing price', async ({
	page
}, info) => {
	const p = info.project.name;
	const depot = `Ziel-Depot ${p}`;
	const [world, bonds] = [`Aktien Welt ${p}`, `Anleihen ${p}`];
	await page.goto('/konten/neu');
	await page.getByLabel('Name', { exact: true }).fill(depot);
	await pick(page, 'Kontoart', 'Depot');
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page).toHaveURL('/konten');
	const pages = [
		await add(page, depot, 'Kauf', world, '80', '100'),
		await add(page, depot, 'Einlieferung', bonds, '40', '50')
	];

	// goals open as a sheet; they must add up to 100 %
	await page.goto('/depot');
	await page.getByRole('link', { name: /Rebalancing/ }).click();
	await expect(page).toHaveURL('/depot/rebalancing');
	await page.getByRole('button', { name: /^Ziele( festlegen)?$/ }).click();
	const sheet = page.getByTestId('form-sheet');
	await expect(sheet.getByTestId('sheet-title')).toHaveText('Ziele');
	// goals left by the other test project (both share the database)
	for (const field of await sheet.getByTestId('goal-fields').locator('input').all())
		await field.fill('');
	await sheet.getByLabel(world, { exact: true }).fill('70');
	await sheet.getByLabel(bonds, { exact: true }).fill('20');
	await expect(sheet.getByTestId('goal-sum')).toContainText(/90,00\s%.*noch 10,00\s%/s);
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(sheet.getByRole('alert')).toContainText(/Es fehlen noch 10,00\s%/);
	await expect(sheet.getByLabel(world, { exact: true })).toHaveValue('70');
	await sheet.getByLabel(bonds, { exact: true }).fill('30');
	await expect(sheet.getByTestId('goal-sum')).toContainText(/100,00\s%/);
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(sheet).toHaveCount(0);

	// securities that were moved in have no price yet: say so instead of guessing
	const problem = page.getByTestId('plan-problem');
	await expect(problem).toContainText('Kurs fehlt');
	await problem.getByRole('link', { name: new RegExp(bonds) }).click();
	await page.getByRole('button', { name: 'Kurs eintragen' }).click();
	await page.getByLabel(/Kurs in EUR/).fill('50');
	await page.getByRole('button', { name: 'Kurs speichern' }).click();
	await expect(toast(page)).toContainText('Kurs gespeichert');

	// 8.000 € and 2.000 €: 80 % instead of 70 %, 20 % instead of 30 %
	await page.goto('/depot/rebalancing');
	await expect(problem).toHaveCount(0);
	const list = page.getByTestId('goal-list');
	await expect(list).toContainText(/80\s%/);
	await expect(list).toContainText(/10\sPunkte über dem Ziel/);
	await expect(list).toContainText(/10\sPunkte unter dem Ziel/);
	// 8.000 ÷ 70 % = 11.428,58 → 1.428,58 € would fix it without a sale
	await expect(page.getByTestId('plan-summary')).toContainText(/1\.428,58\s€/);

	// a deposit of 500 € goes into the bonds: 10 units, then 2.500 of 10.500 = 23,81 %
	await page.getByLabel('Einzahlung').fill('500');
	const buys = page.getByTestId('plan-buy');
	await expect(buys.getByRole('listitem')).toHaveCount(1);
	await expect(buys).toContainText(bonds);
	await expect(buys).toContainText(/10 Stück zu 50,00\s€/);
	await expect(buys).toContainText(/dann 23,8\s%/);
	await expect(page.getByTestId('plan-summary')).toContainText('noch nicht alles im Ziel');
	await page.getByLabel('Einzahlung').fill('abc');
	await expect(page.getByRole('alert')).toContainText('Bitte einen Betrag eingeben');

	// with sales and no new money: 1.000 € from one to the other
	await page.getByLabel('Einzahlung').fill('');
	await page.getByRole('button', { name: 'Auch verkaufen', exact: true }).click();
	await expect(page.getByTestId('plan-sell')).toContainText(world);
	await expect(page.getByTestId('plan-sell')).toContainText(/1\.000,00\s€/);
	await expect(buys).toContainText(/20 Stück/);
	await expect(page.getByTestId('plan-summary')).toContainText('Danach passt deine Aufteilung.');
	await expect(page.getByText('können Steuern anfallen')).toBeVisible();

	// privacy mode: shares, goals and distances stay readable, amounts and unit counts do not
	for (const path of ['/depot/rebalancing', '/depot/rebalancing/ziele']) {
		await page.goto(path);
		await expect(page.getByText(/70\s%|Zusammen/).first()).toBeVisible();
		await page.evaluate(() => (document.documentElement.dataset.privacy = 'on'));
		expect(await readableAmounts(page), path).toEqual([]);
		const shown = await percentages(page);
		expect(shown.hidden, path).toEqual([]);
		expect(shown.readable, path).not.toEqual([]);
	}
	await expect(page.getByLabel(world, { exact: true })).not.toHaveClass(/\bamount\b/);
	await expect(page.getByLabel('Toleranz')).not.toHaveClass(/\bamount\b/);
	await expect(page.getByLabel('Mindestens')).toHaveClass(/\bamount\b/);
	await page.goto('/depot/rebalancing');

	expect(await hasHorizontalOverflow(page)).toBe(false);
	if (p === 'mobile') {
		for (const path of ['/depot/rebalancing', '/depot/rebalancing/ziele']) {
			await page.goto(path);
			const audit = await uxAudit(page);
			expect(audit, path).toMatchObject({
				smallTargets: [],
				tables: 0,
				selects: 0,
				sideways: false
			});
			expect(audit.smallestFont).toBeGreaterThanOrEqual(13);
		}
	}
	// nothing was booked
	await page.goto(pages[1]);
	await expect(page.getByTestId('position')).toContainText('40 Stück');
});
