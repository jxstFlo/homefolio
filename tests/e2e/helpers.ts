import { expect, type Page } from '@playwright/test';
import Database from 'better-sqlite3';

/** Invented password for the test database. */
export const TEST_PASSWORD = 'test-passwort-123';

/** The app starts in English; most tests run in German (first-run.setup.ts). */
export function setLanguage(language: 'de' | 'en'): void {
	const db = new Database('tests/e2e/.data/db/finanzen.db', { fileMustExist: true, timeout: 5000 });
	try {
		db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('language', ?)").run(
			JSON.stringify(language)
		);
	} finally {
		db.close();
	}
}

/** True when the page can be scrolled sideways – which must never happen on a phone. */
export async function hasHorizontalOverflow(page: Page): Promise<boolean> {
	return page.evaluate(
		() => document.documentElement.scrollWidth > document.documentElement.clientWidth
	);
}

/** Chooses `option` in the selection sheet behind the row labelled `label` (replaces <select>). */
export async function pick(page: Page, label: string, option: string): Promise<void> {
	await page.locator(`[data-picker="${label}"]`).last().click();
	await chooseOption(page, label, option);
}

/** Chooses `option` in an already open selection sheet. */
export async function chooseOption(page: Page, label: string, option: string): Promise<void> {
	const list = page.getByRole('listbox', { name: label });
	const choice = list
		.getByRole('option')
		.filter({ has: page.getByText(option, { exact: true }) })
		.first();
	await expect(list).toBeVisible();
	// A click in the first moment, while the sheet still slides in, can get lost.
	await expect(async () => {
		if (await list.isVisible()) await choice.click({ timeout: 2000 });
		await expect(list).toHaveCount(0, { timeout: 1000 });
	}).toPass();
}

/** Current value shown in a selection row. */
export function pickerValue(page: Page, label: string) {
	return page.locator(`[data-picker="${label}"]`).last();
}

/** Booking form: closes the docked panel (calculator, tiles), so the rows behind it are free. */
export async function closeDock(page: Page): Promise<void> {
	const close = page.getByRole('button', { name: 'Eingabe schließen' });
	if (await close.isVisible()) {
		await close.click();
		await expect(close).toHaveCount(0);
	}
}

/** Booking form: picks a category in the docked grid (opens it if needed). */
export async function chooseCategory(page: Page, name: string): Promise<void> {
	const tiles = page.getByTestId('category-tiles');
	// The calculator may only slide in after the first look and then cover the row: try again.
	await expect(async () => {
		if (await tiles.isVisible()) return;
		await closeDock(page);
		await page.getByLabel('Kategorie', { exact: true }).last().click({ timeout: 2000 });
	}).toPass();
	await tiles.getByRole('button', { name, exact: true }).click();
	await expect(tiles).toHaveCount(0);
}

/** Booking form: picks an account for the row `label` ("Konto", "Von Konto", "Auf Konto"). */
export async function chooseAccount(page: Page, label: string, name: string): Promise<void> {
	await closeDock(page);
	await page.getByLabel(label, { exact: true }).last().click();
	const tiles = page.getByTestId('account-tiles');
	await tiles.getByRole('button', { name, exact: true }).click();
	await expect(tiles).toHaveCount(0);
}

export async function save(page: Page, name = 'Speichern'): Promise<void> {
	await page.getByRole('button', { name, exact: true }).last().click();
}

/** Opens the "⋯" menu of the current screen (or sheet) and taps an action. */
export async function menu(page: Page, action: string): Promise<void> {
	await page.getByTestId('menu').last().click();
	await page.getByTestId('action-sheet').last().getByRole('button', { name: action }).click();
}

/** Confirms the question in an action sheet ("Wirklich löschen?"). */
export async function confirm(page: Page, action: string): Promise<void> {
	await page.getByTestId('action-sheet').last().getByRole('button', { name: action }).click();
}

/** The short message at the bottom of the screen. */
export function toast(page: Page) {
	return page.getByTestId('toast').last();
}

/** Euro text ("-1.234,56 €") → cents. */
export function euro(text: string | null): number {
	return Math.round(Number((text ?? '').replace(/[^\d,-]/g, '').replace(',', '.')) * 100);
}

export interface UxAudit {
	/** Tappable elements smaller than 44 × 44 px (with a short description). */
	smallTargets: string[];
	smallestFont: number;
	tables: number;
	selects: number;
	sideways: boolean;
}

/** Measures the whole page: tap targets, font sizes, no tables or dropdowns. */
export function uxAudit(page: Page): Promise<UxAudit> {
	return page.evaluate(() => {
		const visible = (el: Element) => {
			const box = el.getBoundingClientRect();
			return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden';
		};
		const targets = [
			...document.querySelectorAll('a[href], button, select, input:not([type=hidden]), summary')
		].filter((el) => visible(el) && !el.closest('.sr-only'));
		const smallTargets = targets
			.filter((el) => {
				// an input counts with its biggest label (the whole row is tappable)
				const boxes = [el, el.closest('label'), ...((el as HTMLInputElement).labels ?? [])]
					.filter((item): item is Element => item !== null)
					.map((item) => item.getBoundingClientRect());
				return !boxes.some((box) => box.width >= 44 && box.height >= 44);
			})
			.map((el) => `${el.tagName} "${(el.textContent ?? '').trim().slice(0, 30)}"`);
		let smallestFont = 100;
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const parent = node.parentElement;
			if (!parent || !node.textContent?.trim() || !visible(parent)) continue;
			if (parent.closest('.sr-only, svg, canvas')) continue;
			smallestFont = Math.min(smallestFont, parseFloat(getComputedStyle(parent).fontSize));
		}
		return {
			smallTargets,
			smallestFont,
			tables: document.querySelectorAll('table').length,
			selects: [...document.querySelectorAll('select')].filter(visible).length,
			sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth
		};
	});
}

/**
 * A finger swipe made of touch events. Playwright has no touch-move API for WebKit, so the
 * events are created in the page (with plain objects as touch points – the app only reads
 * clientX/clientY).
 */
export async function swipe(
	page: Page,
	from: { x: number; y: number },
	to: { x: number; y: number },
	steps = 8,
	end: 'touchend' | 'touchcancel' = 'touchend'
): Promise<void> {
	await appReady(page);
	await page.evaluate(
		async ({ from, to, steps, end }) => {
			const target = document.elementFromPoint(from.x, from.y) ?? document.body;
			const fire = (type: string, x: number, y: number) => {
				const point = { identifier: 1, target, clientX: x, clientY: y, pageX: x, pageY: y };
				const event = new Event(type, { bubbles: true, cancelable: true });
				const active = type === end ? [] : [point];
				Object.defineProperty(event, 'touches', { value: active });
				Object.defineProperty(event, 'targetTouches', { value: active });
				Object.defineProperty(event, 'changedTouches', { value: [point] });
				target.dispatchEvent(event);
			};
			fire('touchstart', from.x, from.y);
			for (let i = 1; i <= steps; i++) {
				await new Promise((resolve) => setTimeout(resolve, 16));
				fire(
					'touchmove',
					from.x + ((to.x - from.x) * i) / steps,
					from.y + ((to.y - from.y) * i) / steps
				);
			}
			fire(end, to.x, to.y);
		},
		{ from, to, steps, end }
	);
}

/** Waits until the app is interactive and no page transition is running. */
export async function appReady(page: Page): Promise<void> {
	await page.waitForFunction(
		() => document.documentElement.dataset.ready === '1' && !document.documentElement.dataset.vt
	);
}

/** Lock screen: unlocks with the password (fallback to Face ID). */
export async function unlockWithPassword(page: Page): Promise<void> {
	await expect(page.getByTestId('lock-screen')).toBeVisible();
	await page.getByTestId('unlock-password').click();
	await page.getByLabel('Passwort', { exact: true }).fill(TEST_PASSWORD);
	await page.getByRole('button', { name: 'Entsperren', exact: true }).click();
	await expect(page.getByTestId('lock-screen')).toHaveCount(0);
}

/** Settings → App-Sperre ("Sofort", "Nach 1 Minute", "Nach 5 Minuten", "Aus"). */
export async function setAppLock(page: Page, option: string): Promise<void> {
	await page.goto('/einstellungen');
	if (new URL(page.url()).pathname === '/sperre') await unlockWithPassword(page);
	await pick(page, 'Sperren', option);
	await expect(toast(page)).toContainText('Gespeichert');
}

/** Settings → "Im Privatmodus öffnen". While amounts are hidden, switching it off asks for the password. */
export async function setOpenPrivate(page: Page, on: boolean): Promise<void> {
	await page.goto('/einstellungen');
	await appReady(page);
	const toggle = page.getByRole('switch', { name: 'Im Privatmodus öffnen' });
	if ((await toggle.isChecked()) === on) return;
	const hidden = (await page.locator('html').getAttribute('data-privacy')) === 'on';
	await toggle.click();
	if (!on && hidden) await revealWithPassword(page);
	await expect(toast(page)).toContainText('Gespeichert');
	await expect(toggle).toBeChecked({ checked: on });
}

/** The sheet "Beträge anzeigen": password instead of Face ID. */
export async function revealWithPassword(page: Page, password = TEST_PASSWORD): Promise<void> {
	const sheet = page.getByTestId('reveal-sheet');
	await sheet.getByLabel('Passwort').fill(password);
	await sheet.getByRole('button', { name: 'Anzeigen', exact: true }).click();
}

/** Amounts and unit counts that can still be read while the privacy mode is on. */
export function readableAmounts(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const walker = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT);
		const PRIVATE = /\d\s*(€|Stück|Unze|k?g\b)/;
		const found: string[] = [];
		for (const input of document.querySelectorAll<HTMLInputElement>('main input[placeholder]')) {
			if (input.closest('.privacy-exempt') || !/^[\d.]+,\d+$/.test(input.placeholder)) continue;
			if (getComputedStyle(input, '::placeholder').color !== 'rgba(0, 0, 0, 0)')
				found.push(`placeholder ${input.placeholder}`);
		}
		while (walker.nextNode()) {
			const text = walker.currentNode.textContent ?? '';
			if (!PRIVATE.test(text)) continue;
			const element = walker.currentNode.parentElement!;
			if (element.closest('.privacy-exempt') || element.getClientRects().length === 0) continue;
			if (getComputedStyle(element).color !== 'rgba(0, 0, 0, 0)') found.push(text.trim());
		}
		return found;
	});
}

/** Percentages on the page while the privacy mode is on: readable ones and wrongly hidden ones. */
export function percentages(page: Page): Promise<{ readable: string[]; hidden: string[] }> {
	return page.evaluate(() => {
		const walker = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT);
		const result = { readable: [] as string[], hidden: [] as string[] };
		while (walker.nextNode()) {
			const text = walker.currentNode.textContent ?? '';
			if (!/\d\s*(%|Punkte)/.test(text)) continue;
			const element = walker.currentNode.parentElement!;
			if (element.getClientRects().length === 0) continue;
			const hidden = getComputedStyle(element).color === 'rgba(0, 0, 0, 0)';
			result[hidden ? 'hidden' : 'readable'].push(text.trim());
		}
		return result;
	});
}

/** Settings: asks for a backup to download, up to the button "Datei speichern". */
export async function requestBackup(page: Page) {
	await page.getByRole('button', { name: 'Sicherung herunterladen …' }).click();
	const sheet = page.getByRole('dialog');
	await sheet.getByLabel('Passwort').fill(TEST_PASSWORD);
	await sheet.getByRole('button', { name: 'Weiter' }).click();
	await expect(sheet.getByRole('link', { name: 'Datei speichern' })).toBeVisible();
	return sheet;
}

/** Settings: downloads a backup, protected with the password of the app. */
export async function downloadBackup(page: Page) {
	const sheet = await requestBackup(page);
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		sheet.getByRole('link', { name: 'Datei speichern' }).click()
	]);
	return download;
}
