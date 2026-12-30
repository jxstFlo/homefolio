import { expect, test } from './test.ts';
import { hasHorizontalOverflow } from './helpers.ts';

const AREAS = [
	{ path: '/', heading: 'Übersicht' },
	{ path: '/buchungen', heading: 'Buchungen' },
	{ path: '/buchungen/neu', heading: 'Neue Buchung' },
	{ path: '/budgets', heading: 'Budgets' },
	{ path: '/konten', heading: 'Konten' },
	{ path: '/depot', heading: 'Depot' },
	{ path: '/auswertungen', heading: 'Auswertungen' },
	{ path: '/vermoegen', heading: 'Vermögen & Ziele' },
	{ path: '/steuern', heading: 'Steuern' },
	{ path: '/einstellungen', heading: 'Einstellungen' }
];

test('every area opens and fits the screen', async ({ page }, testInfo) => {
	for (const area of AREAS) {
		await page.goto(area.path);
		await expect(page.getByRole('heading', { level: 1, name: area.heading })).toBeVisible();
		expect(await hasHorizontalOverflow(page), `${area.path} scrolls sideways`).toBe(false);
	}
	await page.goto('/');
	await page.screenshot({ path: testInfo.outputPath('uebersicht.png'), fullPage: true });
});

test('amounts are shown in German format', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByTestId('net-worth')).toHaveText(/^-?(\d{1,3}\.)*\d{1,3},\d{2}\s€$/);
});

test('phone: floating glass tab bar with the + button next to it', async ({ page }, testInfo) => {
	test.skip(testInfo.project.name !== 'mobile', 'phone layout');

	await page.goto('/');
	const nav = page.getByTestId('bottom-nav');
	await expect(nav).toBeVisible();
	await expect(page.getByTestId('sidebar')).toBeHidden();

	const labels = await nav
		.getByRole('link')
		.evaluateAll((links) =>
			links.map((link) => link.getAttribute('aria-label') ?? link.textContent?.trim())
		);
	// "+" only in "Buchungen"; elsewhere the tab capsule takes the full width
	expect(labels).toEqual(['Übersicht', 'Buchungen', 'Konten', 'Mehr']);
	await expect(nav.getByRole('link', { name: 'Übersicht' })).toHaveAttribute(
		'aria-current',
		'page'
	);

	// The capsule floats above the bottom edge; every target is big enough for a thumb.
	const viewport = page.viewportSize()!;
	const capsule = (await nav.getByRole('link', { name: 'Übersicht' }).boundingBox())!;
	expect(capsule.y + capsule.height).toBeLessThan(viewport.height - 4);
	expect(capsule.y + capsule.height).toBeGreaterThan(viewport.height - 60);
	for (const link of await nav.getByRole('link').all()) {
		const size = (await link.boundingBox())!;
		expect(size.height).toBeGreaterThanOrEqual(44);
		expect(size.width).toBeGreaterThanOrEqual(44);
	}

	const wide = (await nav.getByRole('link', { name: 'Mehr' }).boundingBox())!;
	expect(wide.x + wide.width).toBeGreaterThan(viewport.width - 24);

	await nav.getByRole('link', { name: 'Buchungen' }).click();
	await expect(page).toHaveURL('/buchungen');
	// "Buchungen": the tab bar keeps the full width, the "+" floats above it at the right (over "Mehr")
	const fab = page.getByTestId('new-booking');
	await expect(fab).toBeVisible();
	const mehr = (await nav.getByRole('link', { name: 'Mehr' }).boundingBox())!;
	expect(mehr.x + mehr.width).toBeGreaterThan(viewport.width - 24);
	const plus = (await fab.boundingBox())!;
	expect(plus.y + plus.height).toBeLessThan(mehr.y);
	expect(plus.y + plus.height).toBeGreaterThan(mehr.y - 40);
	expect(plus.x + plus.width).toBeGreaterThan(viewport.width - 24);
	expect(plus.x + plus.width / 2).toBeGreaterThan(mehr.x);
	expect(plus.width).toBeGreaterThanOrEqual(56);
	await page.screenshot({ path: testInfo.outputPath('buchungen-plus.png') });
	await expect(nav.getByRole('link', { name: 'Buchungen' })).toHaveAttribute(
		'aria-current',
		'page'
	);

	// "+" opens the quick entry as a sheet on top of the current screen.
	await fab.click();
	await expect(page).toHaveURL('/buchungen/neu');
	await expect(page.getByTestId('form-sheet').getByTestId('sheet-title')).toHaveText(
		'Neue Buchung'
	);
	await page.getByTestId('form-sheet').getByTestId('sheet-close').click();
	await expect(page.getByTestId('form-sheet')).toHaveCount(0);
	await expect(page).toHaveURL('/buchungen');

	// "Mehr" leads to the remaining areas.
	await nav.getByRole('link', { name: 'Mehr' }).click();
	await expect(page).toHaveURL('/mehr');
	await page.screenshot({ path: testInfo.outputPath('mehr.png') });
	await page.getByRole('link', { name: 'Einstellungen' }).click();
	await expect(page).toHaveURL('/einstellungen');
	await expect(nav.getByRole('link', { name: 'Mehr' })).toHaveAttribute('aria-current', 'page');

	// Inputs must be at least 16px, otherwise iOS zooms in.
	await page.context().clearCookies();
	await page.goto('/login');
	const fontSize = await page
		.getByLabel('Passwort')
		.evaluate((input) => parseFloat(getComputedStyle(input).fontSize));
	expect(fontSize).toBeGreaterThanOrEqual(16);
	await page.screenshot({ path: testInfo.outputPath('login.png') });
});

test('desktop: sidebar with all areas', async ({ page }, testInfo) => {
	test.skip(testInfo.project.name !== 'desktop', 'desktop layout');

	await page.goto('/');
	const sidebar = page.getByTestId('sidebar');
	await expect(sidebar).toBeVisible();
	await expect(page.getByTestId('bottom-nav')).toBeHidden();

	const labels = await sidebar.getByRole('navigation').getByRole('link').allTextContents();
	expect(labels.map((label) => label.trim())).toEqual([
		'Übersicht',
		'Buchungen',
		'Budgets',
		'Daueraufträge',
		'Konten',
		'Depot',
		'Auswertungen',
		'Vermögen & Ziele',
		'Steuern',
		'Kategorien',
		'Vorlagen',
		'Empfänger',
		'Einstellungen'
	]);

	await sidebar.getByRole('link', { name: 'Konten' }).click();
	await expect(page).toHaveURL('/konten');
	await expect(sidebar.getByRole('link', { name: 'Konten' })).toHaveAttribute(
		'aria-current',
		'page'
	);

	// The content sits next to the sidebar, not underneath it.
	const sidebarBox = (await sidebar.boundingBox())!;
	const headingBox = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
	expect(headingBox.x).toBeGreaterThan(sidebarBox.x + sidebarBox.width);

	// "+ Buchung" opens the quick entry as a dialog.
	await sidebar.getByRole('link', { name: 'Buchung', exact: true }).click();
	await expect(page).toHaveURL('/buchungen/neu');
	await expect(page.getByTestId('form-sheet')).toBeVisible();
});

test('new booking: the amount stays visible above the calculator, also in a low window', async ({
	page
}, testInfo) => {
	const mobile = testInfo.project.name === 'mobile';
	// phone: small iPhone, once with the bars of a Safari tab
	const sizes = mobile
		? [
				[320, 568],
				[375, 548],
				[390, 664]
			]
		: [
				[1280, 600],
				[1280, 700],
				[1280, 800],
				[1280, 1000]
			];
	for (const [width, height] of sizes) {
		await page.setViewportSize({ width, height });
		await page.goto('/buchungen');
		if (mobile) await page.getByTestId('new-booking').click();
		else
			await page.getByTestId('sidebar').getByRole('link', { name: 'Buchung', exact: true }).click();
		const sheet = page.getByTestId('form-sheet');
		const pad = sheet.getByTestId('amount-pad');
		await expect(pad.getByRole('button', { name: 'OK', exact: true })).toBeInViewport({ ratio: 1 });
		// nothing covers the field: it is the topmost element from its upper to its lower edge
		const free = () =>
			sheet.getByLabel('Betrag', { exact: true }).evaluate((field) => {
				const box = field.getBoundingClientRect();
				return [box.y + 6, box.y + box.height - 6].every(
					(y) => document.elementFromPoint(box.x + 8, y) === field
				);
			});
		await expect.poll(free, { message: `${width} × ${height}` }).toBe(true);
		// Let the sheet come to rest: if a click misses the moving field, Playwright scrolls the form by
		// itself and moves the field below the calculator.
		await page.waitForTimeout(600);
		// it stays so while typing, also after tapping into the field
		await sheet.getByLabel('Betrag', { exact: true }).click();
		await pad.getByRole('button', { name: '7', exact: true }).click();
		await page.waitForTimeout(700);
		expect(await free(), `${width} × ${height}, after typing`).toBe(true);
	}
});
