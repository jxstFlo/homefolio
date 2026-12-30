import type { Page } from '@playwright/test';
import { expect, test } from './test.ts';
import { appIconPath, type AppIcon } from '#lib/app-icon.ts';
import { ACCENT_PRESETS, accentPalette, accentStyle } from '#lib/ui/accent.ts';
import { pick, pickerValue, toast } from './helpers.ts';

const LIGHT_BG = 'rgb(255, 255, 255)';
const DARK_BG = 'rgb(0, 0, 0)';

const background = () => getComputedStyle(document.documentElement).backgroundColor;

test.describe('design: light / dark / automatic', () => {
	test.afterEach(async ({ page }) => {
		await page.goto('/einstellungen');
		await page.getByRole('button', { name: 'Automatisch' }).click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'auto');
	});

	test('"Automatisch" follows the device', async ({ page }) => {
		await page.emulateMedia({ colorScheme: 'light' });
		await page.goto('/einstellungen');
		await expect(page.getByRole('button', { name: 'Automatisch' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		expect(await page.evaluate(background)).toBe(LIGHT_BG);

		await page.emulateMedia({ colorScheme: 'dark' });
		expect(await page.evaluate(background)).toBe(DARK_BG);
	});

	test('"Dunkel" and "Hell" override the device and are remembered', async ({ page }, testInfo) => {
		await page.emulateMedia({ colorScheme: 'light' });
		await page.goto('/einstellungen');

		await page.getByRole('button', { name: 'Dunkel' }).click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
		expect(await page.evaluate(background)).toBe(DARK_BG);
		await page.screenshot({
			path: testInfo.outputPath('einstellungen-dunkel.png'),
			fullPage: true
		});

		// Saved on the server: still dark after a reload and on other pages.
		await page.reload();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
		await page.goto('/');
		expect(await page.evaluate(background)).toBe(DARK_BG);
		await page.screenshot({ path: testInfo.outputPath('uebersicht-dunkel.png'), fullPage: true });

		await page.emulateMedia({ colorScheme: 'dark' });
		await page.goto('/einstellungen');
		await page.getByRole('button', { name: 'Hell' }).click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
		expect(await page.evaluate(background)).toBe(LIGHT_BG);
		await page.screenshot({ path: testInfo.outputPath('einstellungen-hell.png'), fullPage: true });
	});
});

test.describe('app icon', () => {
	const links = (page: Page) =>
		page.evaluate(() =>
			['manifest', 'icon', 'apple-touch-icon'].map((rel) =>
				document.querySelector(`link[rel="${rel}"]`)!.getAttribute('href')
			)
		);
	const linksOf = (icon: AppIcon) => [
		expect.stringContaining(appIconPath(icon, 'manifest.webmanifest')),
		expect.stringContaining(appIconPath(icon, 'favicon.svg')),
		expect.stringContaining(appIconPath(icon, 'apple-touch-icon.png'))
	];

	test.afterEach(async ({ page }) => {
		await page.goto('/einstellungen');
		const first = page.getByRole('radio', { name: 'Glas' });
		if (await first.isChecked()) return;
		await first.check({ force: true });
		await expect(toast(page)).toContainText('Gespeichert');
	});

	test('the picked icon is what the device gets when the app is added again', async ({
		page,
		browser,
		baseURL
	}) => {
		await page.goto('/einstellungen');
		await expect(page.getByRole('radio', { name: 'Glas' })).toBeChecked();
		expect(await links(page)).toEqual(linksOf('glas'));

		for (const [name, icon] of [
			['Euro', 'euro'],
			['Schriftzug', 'schriftzug']
		] as const) {
			await page.goto('/einstellungen');
			await page.getByRole('radio', { name }).check({ force: true });
			await expect(toast(page)).toContainText('Gespeichert');
			// at once, without loading the page again
			await expect.poll(() => links(page)).toEqual(linksOf(icon));

			// Safari with no login yet: the login page already has it
			const context = await browser.newContext({
				baseURL,
				storageState: { cookies: [], origins: [] }
			});
			const safari = await context.newPage();
			await safari.goto('/');
			await expect(safari).toHaveURL('/login');
			expect(await links(safari)).toEqual(linksOf(icon));
			const manifest = await (
				await safari.request.get(`/icons/${icon}/manifest.webmanifest`)
			).json();
			for (const src of [
				`/icons/${icon}/apple-touch-icon.png`,
				...manifest.icons.map((entry: { src: string }) => entry.src)
			]) {
				expect(src).toContain(`/icons/${icon}/`);
				const response = await safari.request.get(src);
				expect(response.status()).toBe(200);
				expect(response.headers()['content-type']).toBe('image/png');
			}
			await context.close();
		}
	});

	test('the server refuses an unknown icon', async ({ page, baseURL }) => {
		const response = await page.request.post('/einstellungen?/appIcon', {
			headers: { origin: baseURL!, 'x-sveltekit-action': 'true' },
			form: { icon: '../../x' }
		});
		expect(await response.json()).toMatchObject({ type: 'failure', status: 400 });
	});
});

test.describe('accent colour', () => {
	const colors = () => {
		const style = getComputedStyle(document.documentElement);
		return ['--accent', '--accent-fill', '--positive', '--negative', '--warning'].map((name) =>
			style.getPropertyValue(name).trim()
		);
	};
	const DEFAULT_DARK = ['#4c9dff', '#0a6fe0', '#3fd17a', '#ff6961', '#ffab40'];

	test.beforeEach(async ({ page }) => {
		await page.emulateMedia({ colorScheme: 'dark' });
		await page.goto('/einstellungen');
	});

	test.afterEach(async ({ page }) => {
		await page.goto('/einstellungen');
		const blue = page.getByRole('radio', { name: 'Blau' });
		if (await blue.isChecked()) return;
		await blue.check({ force: true });
		await expect(toast(page)).toContainText('Gespeichert');
	});

	test('a suggested colour applies at once, is remembered, and blue brings the default back', async ({
		page
	}) => {
		await expect(page.getByRole('radio', { name: 'Blau' })).toBeChecked();
		expect(await page.evaluate(colors)).toEqual(DEFAULT_DARK);

		await page.getByRole('radio', { name: 'Violett' }).check({ force: true });
		await expect(toast(page)).toContainText('Gespeichert');
		const violet = await page.evaluate(colors);
		expect(violet[0]).not.toBe(DEFAULT_DARK[0]);
		expect(violet[1]).not.toBe(DEFAULT_DARK[1]);
		// colours with a meaning stay
		expect(violet.slice(2)).toEqual(DEFAULT_DARK.slice(2));

		// already in the page the server sends, so no blue flashes up
		const html = await (await page.request.get('/konten')).text();
		expect(html).toContain(`--user-accent-dark:${violet[0]};`);
		await page.goto('/konten');
		expect(await page.evaluate(colors)).toEqual(violet);

		await page.goto('/einstellungen');
		await expect(page.getByRole('radio', { name: 'Violett' })).toBeChecked();
		await page.getByRole('radio', { name: 'Blau' }).check({ force: true });
		await expect.poll(() => page.evaluate(colors)).toEqual(DEFAULT_DARK);
		await expect(toast(page)).toContainText('Gespeichert');
		await page.reload();
		expect(await page.evaluate(colors)).toEqual(DEFAULT_DARK);
	});

	test('an own colour is saved, stays readable and warns when it looks like minus', async ({
		page
	}) => {
		const own = page.getByLabel('Eigene Farbe');
		await own.fill('#200000');
		await expect(toast(page)).toContainText('Gespeichert');
		// far too dark for a black page: lightened
		expect((await page.evaluate(colors))[0]).not.toBe('#200000');
		await expect(page.getByText('ähnelt')).toHaveCount(0);

		await own.fill('#ff3b30');
		await expect(page.getByText('ähnelt dem Rot für Minus und Löschen')).toBeVisible();
		await expect
			.poll(async () => (await page.request.get('/konten')).text())
			.toContain(accentStyle('#ff3b30'));
		await page.goto('/einstellungen');
		await expect(own).toHaveValue('#ff3b30');
		await expect(page.getByTestId('accent').getByRole('radio', { checked: true })).toHaveCount(0);
	});

	test('leaving right after picking: the page changes and the choice is kept', async ({ page }) => {
		// before the colour is sent, while it is saved and while the page reloads its data
		await page.route(/einstellungen\/__data\.json/, async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 200));
			await route.continue().catch(() => {});
		});
		for (const [index, delay] of [0, 60, 100, 140, 250, 300].entries()) {
			const color = `#7b2cb${index}`;
			await page.goto('/einstellungen');
			await expect(page.locator('html')).toHaveAttribute('data-ready', '1');
			await page.evaluate(
				([color, delay]) => {
					const input = document.querySelector<HTMLInputElement>('input[type="color"]')!;
					input.value = color;
					input.dispatchEvent(new Event('input', { bubbles: true }));
					input.dispatchEvent(new Event('change', { bubbles: true }));
					const link = document.querySelector<HTMLAnchorElement>('nav a[href="/buchungen"]')!;
					setTimeout(() => link.click(), delay);
				},
				[color, delay] as const
			);
			await expect(page, `after ${delay} ms`).toHaveURL('/buchungen');
			await expect
				.poll(async () => (await page.request.get('/konten')).text())
				.toContain(accentStyle(color));
			// the open page shows it too, not the colour from before
			await expect
				.poll(() => page.evaluate(() => document.documentElement.getAttribute('style')))
				.toContain(accentPalette(color).dark.accent);
			await expect(toast(page)).toContainText('Gespeichert');
			await page.waitForTimeout(300);
			expect(
				await page.evaluate(() => document.documentElement.getAttribute('style')),
				`still there after ${delay} ms`
			).toContain(accentPalette(color).dark.accent);
		}
	});

	test('picking quickly on a slow connection never shows an older colour again', async ({
		page
	}) => {
		await page.route(/\?\/accent/, async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 400));
			await route.continue();
		});
		await page.evaluate(() => {
			const root = document.documentElement;
			const seen: string[] = [];
			(window as unknown as { seen: string[] }).seen = seen;
			new MutationObserver(() => {
				const color = getComputedStyle(root).getPropertyValue('--accent').trim();
				if (seen.at(-1) !== color) seen.push(color);
			}).observe(root, { attributeFilter: ['data-accent'] });
		});
		const picks = ['Indigo', 'Pink', 'Türkis', 'Graphit', 'Pink'];
		for (const name of picks) {
			await page.getByRole('radio', { name }).check({ force: true });
			await page.waitForTimeout(150);
		}
		const pink = ACCENT_PRESETS.find((preset) => preset.name === 'Pink')!.value!;
		await expect
			.poll(async () => (await page.request.get('/konten')).text())
			.toContain(accentStyle(pink));
		await expect(toast(page)).toContainText('Gespeichert');
		await page.waitForTimeout(1000);
		expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(
			picks.map(
				(name) =>
					accentPalette(ACCENT_PRESETS.find((preset) => preset.name === name)!.color).dark.accent
			)
		);
		expect(await (await page.request.get('/konten')).text()).toContain(accentStyle(pink));
	});

	test('a colour that could not be saved goes back to the one before', async ({ page }) => {
		await page.route(/\?\/accent/, (route) => route.abort());
		await page.getByRole('radio', { name: 'Pink' }).check({ force: true });
		await expect(toast(page)).toContainText('Server nicht erreichbar');
		await expect(page.getByRole('radio', { name: 'Blau' })).toBeChecked();
		expect(await page.evaluate(colors)).toEqual(DEFAULT_DARK);
	});

	test('the server refuses anything that is not a colour', async ({ page, baseURL }) => {
		const response = await page.request.post('/einstellungen?/accent', {
			headers: { origin: baseURL!, 'x-sveltekit-action': 'true' },
			form: { accent: 'red;background:url(x)' }
		});
		expect(await response.json()).toMatchObject({ type: 'failure', status: 400 });
		await page.reload();
		await expect(page.getByRole('radio', { name: 'Blau' })).toBeChecked();
	});
});

test.describe('leaving a page while it is still saving', () => {
	/** Slow answers: the other tab is tapped before (or while) the page reloads its data. */
	async function slow(page: Page, action: RegExp, ms: number) {
		await page.route(action, async (route) => {
			await new Promise((resolve) => setTimeout(resolve, ms));
			await route.continue();
		});
		await page.route(/__data\.json/, async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 200));
			await route.continue();
		});
	}
	const openAccounts = async (page: Page) => {
		await page.evaluate(() =>
			document.querySelector<HTMLAnchorElement>('nav a[href="/konten"]')!.click()
		);
	};

	test('"Jetzt sichern" does not hold back the tab', async ({ page }) => {
		await slow(page, /\?\/backup/, 500);
		for (const delay of [50, 250, 450]) {
			await page.goto('/einstellungen');
			await expect(page.locator('html')).toHaveAttribute('data-ready', '1');
			await page.getByRole('button', { name: 'Jetzt sichern' }).click();
			await page.waitForTimeout(delay);
			await openAccounts(page);
			await expect(page, `after ${delay} ms`).toHaveURL('/konten');
			await expect(toast(page)).toContainText('Sicherung erstellt');
			await page.waitForTimeout(500);
			await expect(page).toHaveURL('/konten');
		}
	});
});

test.describe('start tab', () => {
	test.afterEach(async ({ page }) => {
		await page.goto('/einstellungen');
		await pick(page, 'Start-Tab', 'Übersicht');
		await expect(toast(page)).toContainText('Gespeichert');
	});

	test('the app opens with the chosen screen', async ({ page }) => {
		await page.goto('/einstellungen');
		await expect(pickerValue(page, 'Start-Tab')).toContainText('Übersicht');
		await pick(page, 'Start-Tab', 'Buchungen');
		await expect(toast(page)).toContainText('Gespeichert');

		// opening the app (full page load of "/") lands on "Buchungen"
		await page.goto('/');
		await expect(page).toHaveURL('/buchungen');
		await expect(page.getByRole('heading', { level: 1, name: 'Buchungen' })).toBeVisible();

		// inside the app, "Übersicht" still opens the overview
		await page.goto('/mehr');
		await page.getByRole('link', { name: 'Übersicht' }).first().click();
		await expect(page).toHaveURL('/');
		await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
	});
});

test('a backup can be created by hand', async ({ page }) => {
	await page.goto('/einstellungen');
	const before = Number(await page.getByTestId('backup-count').textContent());

	await page.getByRole('button', { name: 'Jetzt sichern' }).click();

	await expect(toast(page)).toContainText('Sicherung erstellt');
	await expect(page.getByTestId('backup-count')).toHaveText(String(before + 1));
	await expect(page.getByTestId('backup-latest')).toHaveText(/^\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}$/);
});

test('the version of the app is shown', async ({ page }) => {
	await page.goto('/einstellungen');
	await expect(page.getByTestId('app-version')).toHaveText('e2e');
});
