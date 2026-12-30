import type { Page } from '@playwright/test';
import { expect, test } from './test.ts';
import { appReady, chooseCategory, swipe, toast, uxAudit } from './helpers.ts';

// The rules for the phone, checked in WebKit at iPhone size.
test.skip(({ isMobile }) => !isMobile, 'phone rules');

const PAGES = [
	'/',
	'/buchungen',
	'/buchungen/neu',
	'/konten',
	'/konten/neu',
	'/budgets',
	'/dauerauftraege',
	'/dauerauftraege/neu',
	'/depot',
	'/depot/analyse',
	'/depot/rebalancing',
	'/depot/rebalancing/ziele',
	'/depot/transaktionen/neu',
	'/auswertungen',
	'/vermoegen',
	'/steuern',
	'/steuern/vorabpauschale',
	'/steuern/angaben',
	'/depot/verkaufsrechner',
	'/kategorien',
	'/vorlagen',
	'/empfaenger',
	'/mehr',
	'/einstellungen',
	'/uebersicht'
];

test('every page follows the phone rules (44 px targets, 13 px text, no tables or dropdowns)', async ({
	page
}) => {
	for (const path of PAGES) {
		await page.goto(path);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		const audit = await uxAudit(page);
		expect(audit.smallTargets, `${path}: tap targets below 44 px`).toEqual([]);
		expect(audit.smallestFont, `${path}: smallest text`).toBeGreaterThanOrEqual(13);
		expect(audit.tables, `${path}: tables`).toBe(0);
		expect(audit.selects, `${path}: dropdowns`).toBe(0);
		expect(audit.sideways, `${path}: scrolls sideways`).toBe(false);
	}
});

test('forms: Save at the bottom in reach of the thumb, tab bar hidden', async ({ page }) => {
	for (const path of ['/konten/neu', '/dauerauftraege/neu', '/budgets/neu', '/buchungen/neu']) {
		await page.goto(path);
		const action = page.getByTestId('screen-action').getByRole('button').first();
		const box = (await action.boundingBox())!;
		const viewport = page.viewportSize()!;
		expect(box.height, `${path}: button height`).toBeGreaterThanOrEqual(50);
		expect(box.y, `${path}: in the lower third`).toBeGreaterThan(viewport.height * (2 / 3));
		await expect(page.getByTestId('bottom-nav'), `${path}: no tab bar`).toBeHidden();
	}
});

test('list pages: main action is the "+" top right, no wide button at the bottom', async ({
	page
}) => {
	for (const [path, label] of [
		['/konten', 'Konto hinzufügen'],
		['/budgets', 'Budget anlegen'],
		['/dauerauftraege', 'Dauerauftrag anlegen'],
		['/kategorien', 'Kategorie anlegen'],
		['/vorlagen', 'Vorlage anlegen']
	]) {
		await page.goto(path);
		const add = page.getByTestId('navbar').getByRole('button', { name: label });
		await expect(add, path).toBeVisible();
		expect((await add.boundingBox())!.y, `${path}: top`).toBeLessThan(120);
		await expect(page.getByTestId('screen-action'), path).toHaveCount(0);
		await expect(page.getByTestId('bottom-nav'), path).toBeVisible();
	}
});

test('glass only on controls, and few blurred layers while scrolling', async ({ page }) => {
	await page.goto('/buchungen');
	await page.evaluate(() => window.scrollTo(0, 2500));
	await page.waitForTimeout(300);
	const layers = await page.evaluate(() =>
		[...document.querySelectorAll<HTMLElement>('body *')]
			.filter((el) => {
				const style = getComputedStyle(el);
				const filter = style.backdropFilter || style.getPropertyValue('-webkit-backdrop-filter');
				if (!filter || filter === 'none') return false;
				const box = el.getBoundingClientRect();
				return box.bottom > 0 && box.top < innerHeight && box.width > 0;
			})
			.map((el) => ({ tag: el.tagName, inList: Boolean(el.closest('ul, li, article')) }))
	);
	// navigation bar, its button capsule, tab capsule and "+"
	expect(layers.length).toBeLessThanOrEqual(5);
	expect(layers.filter((layer) => layer.inList)).toEqual([]);
});

// Bug: in light mode the cards of a sheet had the colour of the sheet itself.
test('light mode: the cards of a sheet stand out', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'light' });
	await page.goto('/buchungen');
	await page.getByTestId('new-booking').click();
	const sheet = page.getByTestId('form-sheet').getByRole('dialog');
	await expect(sheet).toBeVisible();
	// measured, not read from the variables: white cards on the grey sheet
	const [card, ground] = await sheet.evaluate((el) => [
		getComputedStyle(el.querySelector('.bg-surface')!).backgroundColor,
		getComputedStyle(el).backgroundColor
	]);
	expect(card).toBe('rgb(255, 255, 255)');
	expect(ground).toMatch(/^rgba\(242, 242, 247, 0\.96/);
});

test('buttons react to a tap and spring back', async ({ page }) => {
	await page.goto('/');
	const tile = page.getByRole('link', { name: /ausgegeben/ });
	// a tap on a phone is over at once: the pressed look must still be visible for a moment
	await tile.evaluate((el) => {
		el.addEventListener('click', (event) => event.preventDefault());
		const seen: string[] = [];
		new MutationObserver(() => seen.push(String(el.hasAttribute('data-pressed')))).observe(el, {
			attributeFilter: ['data-pressed']
		});
		Object.assign(window, { seen });
	});
	await tile.tap();
	await expect(tile).not.toHaveAttribute('data-pressed');
	expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([
		'true',
		'false'
	]);
});

// Bug: the transition name sat on the element around the tab bar. That cuts the glass off from
// the page behind it, so nothing was blurred and text showed through sharply.
test('the glass really blurs the page behind it', async ({ page }) => {
	await page.goto('/buchungen');
	const cutOff = await page.evaluate(() =>
		[
			...document.querySelectorAll<HTMLElement>(
				'[data-testid="bottom-nav"] .glass, [data-testid="navbar"] .glass, [data-testid="navbar-actions"]'
			)
		].flatMap((el) => {
			const found: string[] = [];
			for (let up = el.parentElement; up; up = up.parentElement) {
				const style = getComputedStyle(up);
				const name = style.getPropertyValue('view-transition-name');
				if (up !== document.documentElement && name && name !== 'none') found.push(name);
				if (style.filter !== 'none' || style.opacity !== '1') found.push(up.tagName);
			}
			return found;
		})
	);
	expect(cutOff).toEqual([]);
});

test('overview: amounts stay inside their tile on the smallest iPhone', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto('/');
	for (const id of ['net-worth', 'month-expenses', 'depot-value']) {
		const fits = await page.getByTestId(id).evaluate((el) => {
			const text = document.createRange();
			text.selectNodeContents(el);
			return text.getBoundingClientRect().width <= el.getBoundingClientRect().width + 0.5;
		});
		expect(fits, id).toBe(true);
	}
});

test('controls cannot be selected like text and rows are at least 56 px', async ({ page }) => {
	await page.goto('/konten');
	const row = page.getByRole('link', { name: /Girokonto/ }).first();
	expect(await row.evaluate((el) => getComputedStyle(el).webkitUserSelect)).toBe('none');
	expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(56);
	expect(
		await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY)
	).toBe('none');
});

test('a form sheet closes with a swipe down', async ({ page }) => {
	await page.goto('/buchungen');
	await page.getByTestId('new-booking').click();
	const sheet = page.getByTestId('form-sheet');
	await expect(sheet.getByTestId('sheet-title')).toHaveText('Neue Buchung');
	await page.waitForTimeout(400); // opening animation
	const dialog = (await sheet.getByRole('dialog').boundingBox())!;
	await swipe(
		page,
		{ x: dialog.x + dialog.width / 2, y: dialog.y + 8 },
		{ x: dialog.x + dialog.width / 2, y: dialog.y + 400 }
	);
	await expect(sheet).toHaveCount(0);
	await expect(page).toHaveURL('/buchungen');
});

test('swipe left on a booking to delete it – with undo', async ({ page }, info) => {
	const payee = `Wisch-Test ${info.project.name}`;
	await page.goto('/buchungen/neu');
	await page.getByLabel('Betrag').fill('1,23');
	await chooseCategory(page, 'Freizeit');
	await page.getByLabel('Empfänger').fill(payee);
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/buchungen');

	const row = page.getByRole('link', { name: new RegExp(payee) });
	const box = (await row.boundingBox())!;
	await swipe(
		page,
		{ x: box.x + box.width - 20, y: box.y + box.height / 2 },
		{ x: box.x + 40, y: box.y + box.height / 2 }
	);
	await page
		.getByRole('listitem')
		.filter({ hasText: payee })
		.getByRole('button', { name: 'Löschen' })
		.click();
	await expect(toast(page)).toContainText('Buchung gelöscht');
	await expect(row).toHaveCount(0);
	await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
	await expect(toast(page)).toContainText('wiederhergestellt');
	await expect(row).toHaveCount(1);
});

test('swipe from the left edge goes back (installed app)', async ({ browser }) => {
	// Safari tabs have their own back gesture; the installed app (no "Safari" tab) uses ours.
	const context = await browser.newContext({
		storageState: 'tests/e2e/.auth/session.json',
		viewport: { width: 390, height: 844 },
		hasTouch: true,
		isMobile: true,
		userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile',
		serviceWorkers: 'block'
	});
	const page = await context.newPage();
	await page.goto('/mehr');
	await page.getByRole('link', { name: 'Kategorien' }).click();
	await expect(page).toHaveURL('/kategorien');
	await swipe(page, { x: 5, y: 400 }, { x: 330, y: 410 });
	await expect(page).toHaveURL('/mehr');
	await expect(page.locator('#inhalt')).toHaveCSS('translate', 'none');

	// the system takes the touch over (its own gesture): ours must not go back as well
	await page.getByRole('link', { name: 'Kategorien' }).click();
	await expect(page).toHaveURL('/kategorien');
	await swipe(page, { x: 5, y: 400 }, { x: 330, y: 410 }, 8, 'touchcancel');
	await page.waitForTimeout(600);
	await expect(page).toHaveURL('/kategorien');
	await expect(page.locator('#inhalt')).toHaveCSS('translate', 'none');
	await context.close();
});

test('swipe from the left edge closes the open menu first, the page stays', async ({ page }) => {
	await page.goto('/mehr');
	await page.getByRole('link', { name: 'Budgets' }).first().click();
	await expect(page).toHaveURL('/budgets');
	await page.goto('/konten');
	await page.getByTestId('menu').click();
	const sheet = page.getByTestId('action-sheet');
	await expect(sheet).toBeVisible();
	await page.waitForTimeout(400);
	await swipe(page, { x: 5, y: 700 }, { x: 330, y: 705 });
	await expect(sheet).toHaveCount(0);
	await expect(page).toHaveURL('/konten');

	// a form in a sheet: closed, back on the page below (one step only)
	await page.getByRole('button', { name: 'Konto hinzufügen' }).click();
	const form = page.getByTestId('form-sheet');
	await expect(form.getByLabel('Name', { exact: true })).toBeVisible();
	await page.waitForTimeout(400);
	await swipe(page, { x: 5, y: 500 }, { x: 330, y: 505 });
	await expect(form).toHaveCount(0);
	await expect(page).toHaveURL('/konten');
	// the page is where it was and works
	await expect(page.locator('#inhalt')).toHaveCSS('translate', 'none');
	await page.getByTestId('menu').click();
	await expect(sheet).toBeVisible();

	// a tap at the edge is still a tap: beside the sheet it closes it (not right after opening,
	// that would be the second tap of a double tap)
	await page.waitForTimeout(400);
	await swipe(page, { x: 5, y: 120 }, { x: 5, y: 120 }, 1);
	await expect(sheet).toHaveCount(0);
});

test('tapping the tab of the open page: no reload, no flash, only back to the top', async ({
	page
}) => {
	await page.goto('/mehr');
	const nav = page.getByTestId('bottom-nav');
	await nav.getByRole('link', { name: 'Übersicht' }).click();
	await expect(page).toHaveURL('/');
	await expect(page.getByTestId('net-worth')).toBeVisible();
	await page.waitForTimeout(600);

	await page.evaluate(() => {
		document.getElementById('inhalt')!.style.paddingBottom = '2000px';
		window.scrollTo(0, 500);
		const state = window as unknown as { transitions: number };
		state.transitions = 0;
		const start = document.startViewTransition?.bind(document);
		if (!start) return;
		document.startViewTransition = ((update: ViewTransitionUpdateCallback) => {
			state.transitions++;
			return start(update);
		}) as typeof document.startViewTransition;
	});
	const requests: string[] = [];
	page.on('request', (request) => requests.push(request.url()));

	await nav.getByRole('link', { name: 'Übersicht' }).click();
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
	await nav.getByRole('link', { name: 'Übersicht' }).click();
	await page.waitForTimeout(500);
	expect(requests).toEqual([]);
	const transitions = () =>
		page.evaluate(() => (window as unknown as { transitions: number }).transitions);
	expect(await transitions()).toBe(0);

	// other tabs still work
	await nav.getByRole('link', { name: 'Konten' }).click();
	await expect(page).toHaveURL('/konten');
	await expect(page.getByRole('heading', { level: 1, name: 'Konten' })).toBeVisible();
});

/** One finger on the tab bar: down at the first point, on to the others, up at the last one. */
async function glideOverTabs(page: Page, points: { x: number; y: number }[], lift = true) {
	await appReady(page);
	await page.evaluate(
		async ({ points, lift }) => {
			const target = document.elementFromPoint(points[0].x, points[0].y)!;
			const fire = (type: string, { x, y }: { x: number; y: number }) =>
				target.dispatchEvent(
					new PointerEvent(type, {
						pointerId: 7,
						pointerType: 'touch',
						isPrimary: true,
						bubbles: true,
						cancelable: true,
						clientX: x,
						clientY: y
					})
				);
			fire('pointerdown', points[0]);
			for (const point of points.slice(1)) {
				await new Promise((resolve) => setTimeout(resolve, 30));
				fire('pointermove', point);
			}
			if (lift) fire('pointerup', points.at(-1)!);
		},
		{ points, lift }
	);
}

// Bug: every tab showed the pressed look on its own; now one highlight glides along.
test('tab bar: one highlight follows the finger, the tab below it opens', async ({ page }) => {
	await page.goto('/');
	const nav = page.getByTestId('bottom-nav');
	const lens = page.getByTestId('tab-lens');
	const middle = async (name: string) => {
		const box = (await nav.getByRole('link', { name }).boundingBox())!;
		return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	};
	const lensAt = async () => {
		const box = (await lens.boundingBox())!;
		return box.x + box.width / 2;
	};
	const [first, second, third] = [
		await middle('Übersicht'),
		await middle('Buchungen'),
		await middle('Konten')
	];
	await expect(lens).toHaveCount(1);
	expect(Math.abs((await lensAt()) - first.x)).toBeLessThan(2);

	// between two tabs: it stays below the finger, and nothing opens yet
	const between = { x: (second.x + third.x) / 2, y: first.y };
	await glideOverTabs(page, [first, second, between], false);
	await expect.poll(async () => Math.abs((await lensAt()) - between.x)).toBeLessThan(4);
	await expect(page).toHaveURL('/');
	await glideOverTabs(page, [first, second, third]);
	await expect(page).toHaveURL('/konten');
	await expect(nav.getByRole('link', { name: 'Konten' })).toHaveAttribute('aria-current', 'page');
	await expect.poll(async () => Math.abs((await lensAt()) - third.x)).toBeLessThan(2);

	// pulled far away from the bar: nothing opens, the highlight returns
	await glideOverTabs(page, [third, first, { x: first.x, y: first.y - 200 }]);
	await expect.poll(async () => Math.abs((await lensAt()) - third.x)).toBeLessThan(2);
	await expect(page).toHaveURL('/konten');
});

// Bug: for a moment after gliding every tap was taken for the late click of that gesture.
test('tab bar: a tap right after gliding counts', async ({ page }) => {
	await page.goto('/');
	const nav = page.getByTestId('bottom-nav');
	const middle = async (name: string) => {
		const box = (await nav.getByRole('link', { name }).boundingBox())!;
		return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	};
	const [first, second, third] = [
		await middle('Übersicht'),
		await middle('Buchungen'),
		await middle('Konten')
	];
	await glideOverTabs(page, [first, second]);
	await page.touchscreen.tap(third.x, third.y);
	await expect(page).toHaveURL('/konten');
	await expect(nav.getByRole('link', { name: 'Konten' })).toHaveAttribute('aria-current', 'page');
});

// Bug: the highlight showed the neighbour, but the tab where the finger came down opened.
test('tab bar: a tap that slips over the border opens the highlighted tab', async ({ page }) => {
	await page.goto('/');
	const box = (await page
		.getByTestId('bottom-nav')
		.getByRole('link', { name: 'Konten' })
		.boundingBox())!;
	const y = box.y + box.height / 2;
	await glideOverTabs(page, [
		{ x: box.x - 2, y },
		{ x: box.x + 3, y }
	]);
	await expect(page).toHaveURL('/konten');
});

// Bug: a dark fade behind the bar hid the page below it, so the bar did not seem to float.
test('tab bar: floats, the page stays visible below it', async ({ page }) => {
	await page.goto('/buchungen');
	const nav = page.getByTestId('bottom-nav');
	const bar = (await nav.locator('.glass').boundingBox())!;
	const height = page.viewportSize()!.height;
	expect(height - (bar.y + bar.height)).toBeGreaterThanOrEqual(20);
	const covering = await page.evaluate(
		(y) =>
			[...document.querySelectorAll<HTMLElement>('body *')]
				.filter((el) => {
					const box = el.getBoundingClientRect();
					const style = getComputedStyle(el);
					return (
						style.position === 'fixed' &&
						box.width > 0 &&
						box.top < y &&
						box.bottom > y &&
						(style.backgroundImage !== 'none' || style.backgroundColor !== 'rgba(0, 0, 0, 0)')
					);
				})
				.map((el) => el.className),
		height - 8
	);
	expect(covering).toEqual([]);
});

test('tab bar: a swipe from the left edge stays "back"', async ({ page }) => {
	await page.goto('/mehr');
	await page.getByRole('link', { name: 'Kategorien' }).click();
	await expect(page).toHaveURL('/kategorien');
	const box = (await page.getByTestId('bottom-nav').getByRole('link').first().boundingBox())!;
	const y = box.y + box.height / 2;
	const links = page.getByTestId('bottom-nav').getByRole('link');
	const last = (await links.nth(2).boundingBox())!;
	// starts inside the bar, but in the strip that belongs to the back gesture
	expect(box.x).toBeLessThan(24);
	await glideOverTabs(page, [
		{ x: 23.5, y },
		{ x: last.x + 40, y }
	]);
	await page.waitForTimeout(500);
	await expect(page).toHaveURL('/kategorien');
});

test('menu: large rows of glass, all words readable', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto('/konten');
	await page.getByTestId('menu').click();
	const sheet = page.getByTestId('action-sheet');
	const buttons = sheet.getByRole('dialog').getByRole('button');
	await expect(buttons.last()).toHaveText('Abbrechen');
	await expect
		.poll(async () => {
			const box = (await buttons.last().boundingBox())!;
			return box.y + box.height;
		})
		.toBeLessThan(640);
	for (const button of await buttons.all()) {
		expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(60);
		expect(await button.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
	}
});

// Bug: the invisible frame around a tall menu swallowed taps right beside it.
test('menu: a tap beside it closes it, also at the height of the menu', async ({ page }) => {
	await page.goto('/konten');
	await page.getByTestId('menu').click();
	const sheet = page.getByTestId('action-sheet');
	const menu = sheet.getByRole('dialog').locator('.glass-menu').first();
	await expect(menu).toBeVisible();
	await page.waitForTimeout(500);
	const box = (await menu.boundingBox())!;
	expect(box.x).toBeGreaterThan(8);
	await page.touchscreen.tap(5, box.y + box.height / 2);
	await expect(sheet).toHaveCount(0);
});

test('pull down to refresh: smooth, data only, the spinner always goes away', async ({ page }) => {
	await page.goto('/');
	const indicator = page.getByTestId('pull-indicator');
	const reloads: string[] = [];
	const documents: string[] = [];
	page.on('request', (request) => {
		if (request.url().includes('__data.json')) reloads.push(request.url());
		if (request.resourceType() === 'document') documents.push(request.url());
	});

	// a short pull does nothing
	await swipe(page, { x: 200, y: 200 }, { x: 200, y: 260 }, 6);
	await expect(indicator).toHaveAttribute('data-state', 'idle');
	expect(reloads).toHaveLength(0);

	// a long pull reloads the data (not the page) and the spinner disappears
	await swipe(page, { x: 200, y: 200 }, { x: 200, y: 450 }, 12);
	await expect.poll(() => reloads.length).toBeGreaterThan(0);
	await expect(indicator).toHaveAttribute('data-state', 'idle');
	await expect(indicator).toHaveCSS('opacity', '0');
	expect(documents).toHaveLength(0);
	// only transform and opacity change, never the height of anything
	expect(await indicator.evaluate((el) => getComputedStyle(el).position)).toBe('fixed');

	// failed reload: the spinner still goes away
	await page.route('**/__data.json*', (route) => route.abort());
	await swipe(page, { x: 200, y: 200 }, { x: 200, y: 450 }, 12);
	await expect(indicator).toHaveAttribute('data-state', 'idle');
	await expect(indicator).toHaveCSS('opacity', '0');

	// no answer at all: gone after the timeout
	await page.unroute('**/__data.json*');
	await page.route('**/__data.json*', () => {});
	await swipe(page, { x: 200, y: 200 }, { x: 200, y: 450 }, 12);
	await expect(indicator).toHaveAttribute('data-state', 'refreshing');
	await expect(indicator).toHaveAttribute('data-state', 'idle', { timeout: 12_000 });
	await page.unroute('**/__data.json*');
});

test('a pull that starts on a chart still loading ends properly', async ({ page }) => {
	// the chart library arrives while the finger is down
	await page.route('**/_app/immutable/**', async (route) => {
		const response = await route.fetch();
		if ((await response.text()).includes('zrender')) await page.waitForTimeout(1000);
		await route.fulfill({ response });
	});
	await page.goto('/', { waitUntil: 'commit' });
	const chart = page.getByTestId('chart').first();
	await expect(chart).toHaveAttribute('data-ready', 'false');
	await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
	await swipe(page, { x: 200, y: 200 }, { x: 200, y: 260 }, 120);
	await expect(chart).toHaveAttribute('data-ready', 'true');
	await expect(page.getByTestId('pull-indicator')).toHaveAttribute('data-state', 'idle');
});

test('pull to refresh never takes over normal scrolling', async ({ page }) => {
	await page.goto('/');
	// make sure the page can scroll
	await page.evaluate(() => (document.getElementById('inhalt')!.style.paddingBottom = '2000px'));
	const indicator = page.getByTestId('pull-indicator');
	const reloads: string[] = [];
	page.on('request', (request) => {
		if (request.url().includes('__data.json')) reloads.push(request.url());
	});
	// not at the top: no pull
	await page.evaluate(() => window.scrollTo(0, 300));
	await swipe(page, { x: 200, y: 200 }, { x: 200, y: 450 }, 12);
	// at the top, but the finger goes up first (scrolling down the page): no pull
	await page.evaluate(() => window.scrollTo(0, 0));
	await swipe(page, { x: 200, y: 400 }, { x: 200, y: 150 }, 8);
	// sideways (back swipe area): no pull
	await swipe(page, { x: 100, y: 300 }, { x: 330, y: 380 }, 8);
	await page.waitForTimeout(300);
	expect(reloads).toHaveLength(0);
	await expect(indicator).toHaveCSS('opacity', '0');
});

test('large title shrinks into the bar when scrolling', async ({ page }) => {
	await page.goto('/einstellungen'); // always long enough to scroll
	const bar = page.getByTestId('navbar');
	await expect(bar.locator('p[aria-hidden="true"]')).toHaveCSS('opacity', '0');
	await page.evaluate(() => window.scrollTo(0, 400));
	await expect(bar.locator('p[aria-hidden="true"]')).toHaveCSS('opacity', '1');
});

test('tapping never zooms: no focus zoom, no double-tap zoom, text fields ≥ 16 px', async ({
	page
}) => {
	await page.goto('/buchungen/neu');
	// iOS zooms into a focused field unless the page may not scale up; pinching still works
	// (iOS ignores maximum-scale for the user's own zoom).
	expect(await page.locator('meta[name="viewport"]').getAttribute('content')).toContain(
		'maximum-scale=1'
	);
	// fast taps on the calculator ("0", "0") must not count as a double tap
	expect(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction)).toBe(
		'manipulation'
	);
	const sizes = await page.evaluate(() =>
		[...document.querySelectorAll('input:not([type="hidden"]), textarea')].map((input) =>
			parseFloat(getComputedStyle(input).fontSize)
		)
	);
	expect(sizes.length).toBeGreaterThan(0);
	for (const size of sizes) expect(size).toBeGreaterThanOrEqual(16);
});

test('booking form: keypad high above the edge with big keys, all controls in the app blue', async ({
	page
}) => {
	await page.goto('/buchungen/neu');
	const pad = page.getByTestId('amount-pad');
	await expect(pad).toBeVisible();
	await page.waitForTimeout(400); // sheet animation
	const viewport = page.viewportSize()!;
	const zero = (await pad.getByRole('button', { name: '0', exact: true }).boundingBox())!;
	expect(zero.height).toBeGreaterThanOrEqual(60);
	// lowest row: above the home indicator plus extra room (no safe area in the emulator → ≥ 20)
	expect(viewport.height - (zero.y + zero.height)).toBeGreaterThanOrEqual(20);
	const digitSize = await pad
		.getByRole('button', { name: '7', exact: true })
		.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
	expect(digitSize).toBeGreaterThanOrEqual(26);

	const [accent, fill] = await page.evaluate(() =>
		['var(--accent)', 'var(--accent-fill)'].map((color) => {
			const probe = document.createElement('span');
			probe.style.color = color;
			document.body.append(probe);
			const value = getComputedStyle(probe).color;
			probe.remove();
			return value;
		})
	);
	const ok = pad.getByRole('button', { name: 'OK', exact: true });
	const amount = page.getByLabel('Betrag');
	for (const type of ['Ausgabe', 'Einnahme', 'Umbuchung']) {
		const segment = page
			.getByRole('group', { name: 'Art' })
			.getByRole('button', { name: type, exact: true });
		await segment.click();
		await amount.click();
		await expect(segment).toHaveCSS('background-color', fill);
		await expect(ok).toHaveCSS('background-color', fill);
		await expect(amount).toHaveCSS('color', accent);
	}
});
