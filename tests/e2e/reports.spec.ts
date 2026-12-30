import { expect, test } from './test.ts';
import { pick, swipe } from './helpers.ts';

// Runs after household.spec.ts and planning.spec.ts (alphabetical order), so bookings exist.

test('dashboard shows net worth, history chart, month and tiles', async ({ page }, info) => {
	await page.goto('/');
	await expect(page.getByTestId('net-worth')).toHaveText(/\d,\d{2}\s€$/);
	await expect(page.getByTestId('chart').first()).toHaveAttribute('data-ready', 'true');
	await expect(page.getByTestId('month-expenses')).not.toHaveText(/^0,00/);
	await expect(page.getByRole('heading', { name: 'Budgets' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Demnächst' })).toBeVisible();
	const recent = page.getByRole('region', { name: 'Zuletzt' }).getByRole('listitem');
	expect(await recent.count()).toBeLessThanOrEqual(3);
	await expect(page.getByTestId('range-change')).toHaveText(/\d,\d{2}\s€ (in|seit) /);

	// the range buttons switch the history
	await page.getByRole('button', { name: 'Max' }).click();
	await expect(page.getByRole('button', { name: 'Max' })).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByTestId('range-change')).toContainText('seit Beginn');
	await page.waitForTimeout(400);
	await page.screenshot({ path: info.outputPath('dashboard.png'), fullPage: true });

	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth > document.documentElement.clientWidth
	);
	expect(overflow).toBe(false);
});

test('chart: the day under the finger shows its value until a tap elsewhere', async ({
	page
}, info) => {
	await page.goto('/');
	const chart = page.getByRole('region', { name: 'Nettovermögen' }).getByTestId('chart');
	await expect(chart).toHaveAttribute('data-ready', 'true');
	const hint = chart.locator('div').filter({ hasText: /\d{2}\.\d{2}\.\d{4}/ });
	const box = (await chart.boundingBox())!;
	const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
	if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
	else await page.mouse.move(x, y);
	await expect(hint.last()).toBeVisible();
	await expect(hint.last()).toContainText('€');
	// inside the chart, but not on the touched day
	const at = (await hint.last().boundingBox())!;
	expect(at.y).toBeGreaterThanOrEqual(box.y - 1);
	expect(at.x > x || at.x + at.width < x).toBe(true);
	await page.screenshot({ path: info.outputPath('verlauf.png') });
	const title = page.getByText('Nettovermögen', { exact: true }).first();
	await title.dispatchEvent('pointerdown');
	await expect(hint.last()).toBeHidden();
});

test('chart: sliding past the edge keeps today, scrolling the page shows nothing', async ({
	page
}, info) => {
	test.skip(info.project.name !== 'mobile', 'needs touch');
	await page.goto('/');
	const chart = page.getByRole('region', { name: 'Nettovermögen' }).getByTestId('chart');
	await expect(chart).toHaveAttribute('data-ready', 'true');
	const hint = chart.locator('div').filter({ hasText: /\d{2}\.\d{2}\.\d{4}/ });
	const box = (await chart.boundingBox())!;
	const y = box.y + box.height / 2;
	const today = new Date().toLocaleDateString('de-DE', {
		timeZone: 'Europe/Berlin',
		day: '2-digit',
		month: '2-digit',
		year: 'numeric'
	});

	await swipe(page, { x: box.x + box.width / 2, y }, { x: box.x + box.width - 3, y });
	await expect(hint.last()).toBeVisible();
	await expect(hint.last()).toContainText(today);

	// a swipe up that begins on the chart belongs to the page
	const x = box.x + box.width / 2;
	await swipe(page, { x, y: y + 40 }, { x: x + 4, y: y - 40 });
	await page.waitForTimeout(300);
	await expect(hint.last()).toBeHidden();
});

test('reports: categories, charts, switching the period', async ({ page }, info) => {
	await page.goto('/auswertungen');
	await expect(page.getByTestId('report-period')).toHaveText(/^[A-ZÄ][a-zä]+ \d{4}$/);
	await expect(page.getByTestId('category-breakdown')).toContainText('Lebensmittel');
	await expect(page.getByTestId('category-breakdown')).toContainText('%');
	await expect(page.getByTestId('chart')).toHaveCount(4);
	for (const chart of await page.getByTestId('chart').all()) {
		await expect(chart).toHaveAttribute('data-ready', 'true');
	}
	await page.waitForTimeout(1500);
	await page.screenshot({ path: info.outputPath('auswertungen.png'), fullPage: true });

	// category trend
	await pick(page, 'Kategorie', 'Lebensmittel');
	await expect(page.getByTestId('chart')).toHaveCount(5);

	// a month without bookings
	await page.goto('/auswertungen?zeitraum=monat&monat=2020-01');
	await expect(page.getByTestId('report-period')).toHaveText('Januar 2020');
	await expect(page.getByTestId('savings-rate')).toHaveText('–');

	// year and free period
	await page.getByRole('link', { name: 'Jahr' }).click();
	await expect(page.getByTestId('report-period')).toHaveText(/^\d{4}$/);
	await expect(page.getByTestId('category-breakdown')).toContainText('Lebensmittel');
	await page.getByRole('link', { name: 'Zeitraum' }).click();
	await page.getByRole('button', { name: /^Zeitraum/ }).click();
	await expect(page.getByLabel('Von', { exact: true })).toBeVisible();
	await page.getByLabel('Von', { exact: true }).fill('2026-01-01');
	await page.getByRole('button', { name: 'Anzeigen' }).click();
	await expect(page.getByTestId('report-period')).toContainText('01.01.2026');
});
