/// <reference lib="webworker" />
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';
import { appIconPath, DEFAULT_APP_ICON } from '#lib/app-icon.ts';
import { APP_NAME } from '#lib/app-name.ts';
import { t } from '#lib/i18n/offline/index.ts';
import {
	DEFAULT_LANGUAGE,
	isLanguage,
	setLanguageSource,
	type Language
} from '#lib/i18n/language.ts';

// Offline support:
// - the app shell (scripts, styles, icons) is stored when the app is installed; after an update the
//   files of the version before are kept too, for pages that were stored back then,
// - every page that was opened online is kept and shown again when there is no connection,
// - nothing is ever stored for requests that change data.
//
// Offline entry of bookings is handled by the page itself (IndexedDB outbox), not here.
//
// App lock (Face ID): while it is on, no page with data is kept at all – offline, the app shows
// only the lock screen and the booking entry, which carry no existing data (src/lib/ui/app-lock.ts
// stores the switch in the "entry" cache).

const SHELL = `shell-${version}`;
const PAGES = 'pages';
const ENTRY = 'entry';
/** Kept when signing out: the page without a connection needs it then too. */
const LANGUAGE = 'language';
const LANGUAGE_KEY = '/__language';
const LOCK_MODE_KEY = '/__lock-mode';
const LOCK_PAGES = ['/sperre', '/sperre/buchung'];
// The manifest lists the paths without the leading slash that `url.pathname` has.
const toPathname = (entry: { path: string }) => `/${entry.path}`;
const SHELL_PATHS = [...immutable, ...assets].map(toPathname);
/** Files that keep their address when they change (icons), unlike those under BUILD_FILES. */
const ASSETS = new Set(assets.map(toPathname));
/** Scripts and styles: their names contain a hash, so a stored one is never outdated. */
const BUILD_FILES = '/_app/immutable/';

/** Never served from or written to a cache. */
const NETWORK_ONLY = [
	/^\/api\//,
	/^\/healthz$/,
	/^\/logout$/,
	/^\/login/,
	/^\/setup/,
	/^\/einstellungen\/(backup|export)/
];

/** Shown for a page that is not stored. */
function offlinePage(language: Language): string {
	setLanguageSource(() => language);
	return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline · ${APP_NAME}</title><style>body{font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:1.5rem;text-align:center;background:#fff;color:#1d1d1f;font-size:17px}@media(prefers-color-scheme:dark){body{background:#000;color:#f5f5f7}}a{color:inherit}</style></head><body><div><h1>${t.title}</h1><p>${t.notStored}</p><p><a href="/buchungen/neu">${t.addBooking}</a> · <a href="/">${t.toOverview}</a></p></div></body></html>`;
}

/** The language of the last answer of the server; undefined until one has arrived. */
async function storedLanguage(): Promise<Language | undefined> {
	const stored = await (await (await caches.open(LANGUAGE)).match(LANGUAGE_KEY))?.text();
	return isLanguage(stored) ? stored : undefined;
}

/**
 * Remembers the language for the time without a connection. When it was switched, maybe on another
 * device, the pages stored so far are in the old one: they are removed. The lock screen and the
 * booking entry stay until the app has fetched them again (src/lib/ui/app-lock.ts), so there is
 * always one.
 */
async function noteLanguage(response: Response): Promise<void> {
	const answered = response.headers.get('content-language');
	if (!isLanguage(answered) || answered === (await storedLanguage())) return;
	await caches.delete(PAGES);
	await (await caches.open(LANGUAGE)).put(LANGUAGE_KEY, new Response(answered));
}

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(SHELL)
			.then((cache) => cache.addAll(SHELL_PATHS))
			.then(() => self.skipWaiting())
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(tidyUp().then(() => self.clients.claim()));
});

/** The scripts and styles that a stored page asks for. */
async function filesOf(page: Response | undefined): Promise<string[]> {
	if (!page?.headers.get('content-type')?.includes('text/html')) return [];
	return (await page.text()).match(/\/_app\/immutable\/[\w./-]+/g) ?? [];
}

/**
 * After an update: keeps the files of this version and the one before, and older ones only for
 * the lock pages. "Buchung erfassen" is renewed after unlocking, which may be several updates away.
 * Other pages that need older files are removed.
 */
async function tidyUp(): Promise<void> {
	const keys = await caches.keys(); // oldest first
	const shells = new Map<string, Set<string>>(); // newest first
	for (const key of keys.filter((key) => key.startsWith('shell-')).reverse()) {
		const stored = await (await caches.open(key)).keys();
		// empty: storing the files was interrupted
		if (stored.length) shells.set(key, new Set(stored.map(({ url }) => new URL(url).pathname)));
	}
	const previous = [...shells.keys()].find((key) => key !== SHELL);
	const keep = new Set([SHELL, PAGES, ENTRY, LANGUAGE, ...(previous ? [previous] : [])]);

	const entry = await caches.open(ENTRY);
	for (const path of LOCK_PAGES) {
		const needed = await filesOf(await entry.match(path));
		if (needed.every((file) => shells.get(SHELL)?.has(file))) continue;
		const fitting = [...shells].find(([, files]) => needed.every((file) => files.has(file)));
		if (fitting) keep.add(fitting[0]);
	}
	await Promise.all(keys.filter((key) => !keep.has(key)).map((key) => caches.delete(key)));

	const kept = [...shells].filter(([key]) => keep.has(key)).map(([, files]) => files);
	const pages = await caches.open(PAGES);
	for (const request of await pages.keys()) {
		const needed = await filesOf(await pages.match(request));
		const fits =
			!new URL(request.url).pathname.startsWith(BUILD_FILES) && // belongs into the shell
			needed.every((file) => kept.some((files) => files.has(file)));
		if (!fits) await pages.delete(request);
	}
}

/** Scripts and styles: from the shell, also from the one before the last update. */
async function buildFile(request: Request): Promise<Response> {
	const cached = await caches.match(request);
	if (cached) return cached;
	const response = await fetch(request);
	// Right after an update, until its service worker has taken over.
	if (response.ok) {
		const cache = await caches.open(SHELL);
		await cache.put(request, response.clone()).catch(() => undefined);
	}
	return response;
}

/** Icons: from the server, so a new drawing shows up at once; the stored one only when offline. */
async function asset(request: Request): Promise<Response> {
	try {
		return await fetch(request);
	} catch (error) {
		// stored without the number that the app adds to the address (ICON_VERSION)
		const cached = await (await caches.open(SHELL)).match(request, { ignoreSearch: true });
		if (cached) return cached;
		throw error;
	}
}

async function lockOn(): Promise<boolean> {
	const flag = await (await caches.open(ENTRY)).match(LOCK_MODE_KEY);
	return flag ? (await flag.text()) === 'on' : false;
}

/** Lock screen and offline booking entry: kept separately, they show no existing data. */
async function lockPage(request: Request, path: string): Promise<Response> {
	const cache = await caches.open(ENTRY);
	try {
		const response = await fetch(request);
		await noteLanguage(response).catch(() => undefined);
		if (response.ok && !response.redirected) await cache.put(path, response.clone());
		return response;
	} catch (error) {
		const cached = await cache.match(path);
		if (cached) return cached;
		throw error;
	}
}

async function networkFirst(request: Request): Promise<Response> {
	const locked = await lockOn();
	try {
		const response = await fetch(request);
		await noteLanguage(response).catch(() => undefined);
		// Redirects (e.g. to the login) and errors are not worth keeping; with the app lock on,
		// nothing with data is kept.
		if (response.ok && !response.redirected && !locked)
			await (await caches.open(PAGES)).put(request, response.clone());
		return response;
	} catch (error) {
		// Locked and offline: only the lock screen (with "Buchung erfassen") is available.
		if (
			locked &&
			request.mode === 'navigate' &&
			(await caches.open(ENTRY).then((c) => c.match('/sperre')))
		) {
			return Response.redirect(new URL('/sperre', self.location.origin).href, 302);
		}
		const cache = await caches.open(PAGES);
		const cached = locked
			? undefined
			: ((await cache.match(request)) ?? (await cache.match(request, { ignoreSearch: true })));
		if (cached) return cached;
		if (request.mode === 'navigate') {
			return new Response(offlinePage((await storedLanguage()) ?? DEFAULT_LANGUAGE), {
				status: 503,
				headers: { 'Content-Type': 'text/html; charset=utf-8' }
			});
		}
		throw error;
	}
}

self.addEventListener('fetch', (event) => {
	const { request } = event;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;

	if (request.method !== 'GET') {
		// Signing out removes everything that was kept for offline reading.
		if (url.pathname === '/logout')
			event.waitUntil(Promise.all([caches.delete(PAGES), caches.delete(ENTRY)]));
		return;
	}
	if (url.pathname.startsWith(BUILD_FILES)) {
		event.respondWith(buildFile(request));
		return;
	}
	if (ASSETS.has(url.pathname)) {
		event.respondWith(asset(request));
		return;
	}
	if (NETWORK_ONLY.some((pattern) => pattern.test(url.pathname))) return;
	if (LOCK_PAGES.includes(url.pathname) && request.mode === 'navigate') {
		event.respondWith(lockPage(request, url.pathname));
		return;
	}
	event.respondWith(networkFirst(request));
});

self.addEventListener('message', (event) => {
	const data = event.data as { type?: string; urls?: string[] } | undefined;
	// The app asks to keep the pages needed for offline entry, even if they were not opened yet.
	if (data?.type === 'warm' && Array.isArray(data.urls)) {
		event.waitUntil(
			lockOn().then(async (locked) => {
				if (locked) return; // nothing with data is kept while the app lock is on
				const cache = await caches.open(PAGES);
				await Promise.all(
					data.urls!.map(async (url) => {
						try {
							const response = await fetch(url, { credentials: 'same-origin' });
							if (response.ok && !response.redirected) await cache.put(url, response);
						} catch {
							// offline or not reachable: try again next time
						}
					})
				);
			})
		);
	}
});

// Push notifications (budget warnings, due standing orders). The message arrives encrypted
// from the push service of the device maker; the browser decrypts it before this handler runs.
self.addEventListener('push', (event) => {
	let data: {
		title?: string;
		body?: string;
		url?: string;
		tag?: string;
		badge?: number;
		icon?: string;
	};
	try {
		data = event.data?.json() ?? {};
	} catch {
		data = { body: event.data?.text() };
	}
	const badge = typeof data.badge === 'number' ? data.badge : null;
	const navigatorWithBadge = self.navigator as Navigator & {
		setAppBadge?: (count?: number) => Promise<void>;
		clearAppBadge?: () => Promise<void>;
	};
	event.waitUntil(
		Promise.all([
			self.registration.showNotification(data.title ?? APP_NAME, {
				body: data.body,
				tag: data.tag,
				icon: data.icon ?? appIconPath(DEFAULT_APP_ICON, 'icon-192.png'),
				data: { url: data.url ?? '/' }
			}),
			badge === null
				? Promise.resolve()
				: badge > 0
					? navigatorWithBadge.setAppBadge?.(badge)
					: navigatorWithBadge.clearAppBadge?.()
		]).catch(() => undefined)
	);
});

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const url = new URL(
		(event.notification.data as { url?: string } | null)?.url ?? '/',
		self.location.origin
	).href;
	event.waitUntil(
		self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
			const open = windows.find((client) => client.url.startsWith(self.location.origin));
			if (open) {
				return open.focus().then((client) => client.navigate(url));
			}
			return self.clients.openWindow(url);
		})
	);
});
