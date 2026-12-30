import type { Page } from '@playwright/test';
import Database from 'better-sqlite3';
import { expect, test } from './test.ts';
import {
	appReady,
	chooseCategory,
	setAppLock,
	setOpenPrivate,
	unlockWithPassword
} from './helpers.ts';

test.use({ serviceWorkers: 'allow' });

test('offline: read the last state, enter a booking, sync when back online', async ({
	page,
	context
}, info) => {
	const payee = `Offline-Kiosk ${info.project.name}`;

	// Online: the service worker takes over and keeps the opened pages.
	await page.goto('/buchungen');
	await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
	await page.reload();
	await expect
		.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
		.toBe(true);
	await appReady(page);
	await page.goto('/buchungen/neu');
	await appReady(page);
	await page.goto('/buchungen');
	await appReady(page);
	await expect(page.getByRole('heading', { level: 1, name: 'Buchungen' })).toBeVisible();

	await context.setOffline(true);
	try {
		// Reading works without a connection.
		await page.reload();
		await expect(page.getByRole('heading', { level: 1, name: 'Buchungen' })).toBeVisible();
		await expect(page.getByTestId('outbox')).toContainText('Du bist offline');
		await expect(page.getByTestId('transaction-list')).toBeVisible();

		// A new booking goes into the queue.
		await page.goto('/buchungen/neu');
		await page.getByLabel('Betrag').fill('6,66');
		await chooseCategory(page, 'Freizeit');
		await page.getByLabel('Empfänger').fill(payee);
		await page.getByRole('button', { name: 'Speichern', exact: true }).click();
		await expect(page.getByTestId('offline-message')).toContainText('Offline gespeichert');
		await expect(page.getByTestId('outbox')).toContainText('Eine Buchung wartet');
		await expect(page.getByTestId('outbox')).toContainText(payee);
		await page.screenshot({ path: info.outputPath('offline.png'), fullPage: true });

		// A page that was never opened shows a friendly notice instead of a browser error.
		await page.goto('/kategorien/neu');
		await expect(page.getByRole('heading', { name: 'Du bist offline' })).toBeVisible();
		await page.goto('/buchungen/neu');
		await expect(page.getByTestId('outbox')).toContainText(payee);
	} catch (error) {
		await context.setOffline(false);
		throw error;
	}

	// Back online: the booking is sent by itself and booked exactly once.
	const sent = page.waitForResponse((response) => response.url().endsWith('/api/transactions'));
	await context.setOffline(false);
	expect((await sent).status()).toBe(201);
	await expect(page.getByTestId('outbox')).toHaveCount(0, { timeout: 15_000 });
	await page.goto(`/buchungen?q=${encodeURIComponent(payee)}`);
	await expect(page.getByTestId('transaction-list').getByRole('link')).toHaveCount(1);
	await expect(page.getByRole('link', { name: new RegExp(payee) })).toContainText('-6,66');
});

test('offline with the app lock: no data, only "Buchung erfassen"', async ({
	page,
	context
}, info) => {
	const payee = `Gesperrt-Kiosk ${info.project.name}`;
	await page.goto('/buchungen');
	await expect
		.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
		.toBe(true);
	await setAppLock(page, 'Sofort');
	try {
		// with the lock on, no page with data is kept; the lock pages are
		await page.goto('/buchungen');
		await appReady(page);
		await expect
			.poll(() =>
				page.evaluate(async () => ({
					pages: (await (await caches.open('pages')).keys()).length,
					lock: !!(await (await caches.open('entry')).match('/sperre')),
					entry: !!(await (await caches.open('entry')).match('/sperre/buchung'))
				}))
			)
			.toEqual({ pages: 0, lock: true, entry: true });

		// to the background (locks at once), then the connection is gone
		await page.evaluate(() => fetch('/api/sperre/pause', { method: 'POST' }));
		await context.setOffline(true);
		try {
			// any page: the lock screen, without data and without a way to unlock
			await page.goto('/buchungen');
			await expect(page).toHaveURL('/sperre');
			await expect(page.getByTestId('lock-offline')).toBeVisible();
			await expect(page.getByTestId('unlock-password')).toHaveCount(0);
			await expect(page.locator('body')).not.toContainText('€');
			await page.screenshot({ path: info.outputPath('offline-locked.png'), fullPage: true });

			// "Buchung erfassen" works and goes into the queue
			await page.getByTestId('lock-offline-entry').click();
			await expect(page).toHaveURL('/sperre/buchung');
			await expect(page.getByTestId('locked-entry')).toBeVisible();
			await page.getByLabel('Betrag').fill('4,20');
			await chooseCategory(page, 'Freizeit');
			await page.getByLabel('Empfänger').fill(payee);
			await page.getByRole('button', { name: 'Speichern', exact: true }).click();
			await expect(page.getByTestId('offline-message')).toContainText('Offline gespeichert');
			await expect(page.getByTestId('outbox')).toContainText(payee);
		} finally {
			await context.setOffline(false);
		}

		// online again: still waiting (locked), sent once unlocked
		await page.goto('/sperre');
		await expect(page.getByTestId('lock-screen')).toBeVisible();
		expect((await page.request.get('/api/payees')).status()).toBe(423);
		await unlockWithPassword(page);
		await expect(page.getByTestId('outbox')).toHaveCount(0, { timeout: 15_000 });
		await page.goto(`/buchungen?q=${encodeURIComponent(payee)}`);
		await expect(page.getByTestId('transaction-list').getByRole('link')).toHaveCount(1);
	} finally {
		await setAppLock(page, 'Aus');
	}
});

test('offline: pages stored before the app opened in privacy mode are removed', async ({
	page
}) => {
	await page.goto('/buchungen');
	await page.evaluate(async () => {
		const pages = await caches.open('pages');
		const stored = (privacy: string) =>
			new Response(`<html data-privacy="${privacy}"></html>`, {
				headers: { 'content-type': 'text/html; charset=utf-8' }
			});
		await pages.put('/alt-offen', stored('off'));
		await pages.put('/alt-verdeckt', stored('on'));
	});
	const kept = () =>
		page.evaluate(async () => {
			const pages = await caches.open('pages');
			return [!!(await pages.match('/alt-offen')), !!(await pages.match('/alt-verdeckt'))];
		});
	expect(await kept()).toEqual([true, true]);
	await setOpenPrivate(page, true);
	try {
		await expect.poll(kept).toEqual([false, true]);
	} finally {
		await setOpenPrivate(page, false);
	}
});

test('app lock: a reload through the service worker counts as opening the app', async ({
	page
}) => {
	await page.goto('/buchungen');
	await expect
		.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
		.toBe(true);
	await setAppLock(page, 'Sofort');
	try {
		// unlocked a while ago
		const db = new Database('tests/e2e/.data/db/finanzen.db');
		db.prepare('UPDATE sessions SET unlocked_at = ?').run(
			new Date(Date.now() - 60_000).toISOString()
		);
		db.close();
		await page.reload();
		await expect(page.getByTestId('lock-screen')).toBeVisible();
	} finally {
		await setAppLock(page, 'Aus');
	}
});

/** The browser may drop its own cache at any time; the files stored by the app must be enough. */
async function clearBrowserCache(page: Page) {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Network.clearBrowserCache');
	await cdp.detach();
}

test('offline with the app lock: works from the stored app files alone', async ({
	page,
	context
}, info) => {
	const payee = `Speicher-Kiosk ${info.project.name}`;
	await page.goto('/buchungen');
	await expect
		.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
		.toBe(true);
	await setAppLock(page, 'Sofort');
	try {
		await page.goto('/buchungen');
		await appReady(page);
		await expect
			.poll(() =>
				page.evaluate(async () => !!(await (await caches.open('entry')).match('/sperre/buchung')))
			)
			.toBe(true);
		await page.evaluate(() => fetch('/api/sperre/pause', { method: 'POST' }));

		await clearBrowserCache(page);
		await context.setOffline(true);
		const failed: string[] = [];
		page.on('requestfailed', (request) => {
			const { pathname } = new URL(request.url());
			if (pathname.startsWith('/_app/immutable/')) failed.push(pathname);
		});
		try {
			await page.goto('/buchungen');
			await expect(page).toHaveURL('/sperre');
			await expect(page.getByTestId('lock-screen')).toBeVisible();
			expect(failed).toEqual([]);
			await page.getByTestId('lock-offline-entry').click();
			await expect(page).toHaveURL('/sperre/buchung');
			await expect(page.getByTestId('locked-entry')).toBeVisible();
			await page.getByLabel('Betrag').fill('3,30');
			await chooseCategory(page, 'Freizeit');
			await page.getByLabel('Empfänger').fill(payee);
			await page.getByRole('button', { name: 'Speichern', exact: true }).click();
			await expect(page.getByTestId('offline-message')).toContainText('Offline gespeichert');
			await expect(page.getByTestId('outbox')).toContainText(payee);
			expect(failed).toEqual([]);
		} finally {
			await context.setOffline(false);
		}

		await page.goto('/sperre');
		await unlockWithPassword(page);
		await expect(page.getByTestId('outbox')).toHaveCount(0, { timeout: 15_000 });
		await page.goto(`/buchungen?q=${encodeURIComponent(payee)}`);
		await expect(page.getByTestId('transaction-list').getByRole('link')).toHaveCount(1);
	} finally {
		await setAppLock(page, 'Aus');
	}
});

test('app update: the booking entry of the lock screen keeps its files until it is renewed', async ({
	page
}) => {
	const FILE = '/_app/immutable/entry/';
	const controlled = () =>
		expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
	/** Leaves files of earlier versions behind, then installs the running version anew. */
	const updateAfter = async (versions: string[]) => {
		await page.evaluate(
			async ({ file, versions }) => {
				for (const key of await caches.keys())
					if (/^shell-\d{2,}/.test(key)) await caches.delete(key);
				for (const version of versions) {
					const shell = await caches.open(`shell-${version}`);
					await shell.put(`${file}start.old${version}.js`, new Response(`old ${version}`));
				}
				await (await navigator.serviceWorker.getRegistration())!.unregister();
			},
			{ file: FILE, versions }
		);
		await page.reload();
		await controlled();
		return page.evaluate(async () => (await caches.keys()).filter((key) => /^shell-\d$/.test(key)));
	};
	const storedEntry = () =>
		page.evaluate(async () =>
			(await (await caches.open('entry')).match('/sperre/buchung'))?.text()
		);
	await page.goto('/buchungen');
	await controlled();
	await setAppLock(page, 'Sofort');
	try {
		await page.goto('/buchungen');
		await appReady(page);
		await expect.poll(storedEntry).toBeTruthy();
		await page.evaluate(() => fetch('/api/sperre/pause', { method: 'POST' }));
		await page.goto('/sperre');
		await expect(page.getByTestId('lock-screen')).toBeVisible();

		// stored by version 1; versions 2 and 3 came without unlocking in between
		await page.evaluate(async (file) => {
			const html = `<script src="../..${file}start.old1.js"></script>`;
			await (
				await caches.open('entry')
			).put('/sperre/buchung', new Response(html, { headers: { 'content-type': 'text/html' } }));
		}, FILE);
		expect(await updateAfter(['1', '2', '3'])).toEqual(['shell-1', 'shell-3']);
		const script = await page.evaluate(
			async (path) => (await fetch(path)).text(),
			`${FILE}start.old1.js`
		);
		expect(script).toBe('old 1');

		// unlocking renews the booking entry; the next update removes the old files
		await unlockWithPassword(page);
		await expect.poll(storedEntry).not.toContain('start.old1.js');
		expect(await updateAfter(['4'])).toEqual(['shell-4']);
	} finally {
		await setAppLock(page, 'Aus');
	}

	// without the lock the page is not needed, so it holds no files either
	await page.goto('/buchungen');
	await expect.poll(storedEntry).toBeUndefined();
});

test('app update: stored pages keep their files, older ones go, icons are never outdated', async ({
	page,
	context
}) => {
	const FILE = '/_app/immutable/entry/';
	const ICON = '/icons/glas/favicon.svg';
	const controlled = () =>
		expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
	await page.goto('/buchungen');
	await controlled();

	// what two earlier versions of the app would have left behind
	await page.evaluate(async (file) => {
		for (const key of await caches.keys()) if (key.startsWith('shell-')) await caches.delete(key);
		const pages = await caches.open('pages');
		for (const version of ['1', '2']) {
			const script = `${file}start.old${version}.js`;
			await (await caches.open(`shell-${version}`)).put(script, new Response(`old ${version}`));
			await pages.put(
				`/alt/${version}`,
				new Response(`<script src="..${script}"></script>`, {
					headers: { 'content-type': 'text/html' }
				})
			);
		}
		await pages.put(`${file}left.js`, new Response('left'));
		await caches.open('shell-3'); // an update that broke off
		await (await navigator.serviceWorker.getRegistration())!.unregister();
	}, FILE);
	await page.reload();
	await controlled();

	const stored = () =>
		page.evaluate(async (file) => {
			const paths = (await (await caches.open('pages')).keys()).map((r) => new URL(r.url).pathname);
			return {
				oldShells: (await caches.keys()).filter((key) => /^shell-\d$/.test(key)),
				oldPages: paths.filter((path) => path.startsWith('/alt/') || path.startsWith(file))
			};
		}, FILE);
	await expect.poll(stored).toEqual({ oldShells: ['shell-2'], oldPages: ['/alt/2'] });

	const read = (path: string) => page.evaluate(async (p) => (await fetch(p)).text(), path);
	expect(await read(`${FILE}start.old2.js`)).toBe('old 2');

	// the icon comes from the server; the stored one is only for offline use
	await page.evaluate(async (icon) => {
		const shell = (await caches.keys()).find((key) => /^shell-\d{2,}/.test(key))!;
		await (await caches.open(shell)).put(icon, new Response('stored icon'));
	}, ICON);
	expect(await read(`${ICON}?v=99`)).toContain('<svg');
	await clearBrowserCache(page);
	await context.setOffline(true);
	try {
		expect(await read(`${ICON}?v=100`)).toBe('stored icon');
	} finally {
		await context.setOffline(false);
	}
});

test('offline: after the language was switched, nothing stored is left in the old one', async ({
	page,
	context
}) => {
	const setLanguage = (language: 'de' | 'en') => {
		const db = new Database('tests/e2e/.data/db/finanzen.db', { timeout: 5000 });
		db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('language', ?)").run(
			JSON.stringify(language)
		);
		db.close();
	};
	/** Languages of the stored pages, and whether "Budgets" is one of them. */
	const stored = () =>
		page.evaluate(async () => {
			const pages = await caches.open('pages');
			const languages = new Set<string>();
			for (const request of await pages.keys()) {
				const answer = (await pages.match(request))!;
				if (answer.headers.get('content-type')?.includes('text/html'))
					languages.add(/<html\s+lang="(\w+)"/.exec(await answer.text())?.[1] ?? '?');
			}
			return { languages: [...languages], budgets: !!(await pages.match('/budgets')) };
		});
	const openWithoutConnection = async (title: string) => {
		await context.setOffline(true);
		try {
			await page.goto('/kategorien/neu');
			await expect(page.getByRole('heading', { name: title })).toBeVisible();
		} finally {
			await context.setOffline(false);
		}
	};

	await page.goto('/konten');
	await expect
		.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
		.toBe(true);
	await page.goto('/budgets');
	await expect.poll(stored).toEqual({ languages: ['de'], budgets: true });
	await openWithoutConnection('Du bist offline');

	setLanguage('en'); // on another device
	try {
		await page.goto('/konten');
		await expect(page.locator('html')).toHaveAttribute('lang', 'en');
		await expect.poll(stored).toEqual({ languages: ['en'], budgets: false });
		await openWithoutConnection('You are offline');
		await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	} finally {
		setLanguage('de');
	}
	await page.goto('/konten');
	await expect(page.locator('html')).toHaveAttribute('lang', 'de');
	await openWithoutConnection('Du bist offline');
});
