// Browser side of the app lock (the server side is src/lib/server/auth/lock.ts).
//
// - Going to the background covers the screen at once (the app switcher shows no amounts) and
//   tells the server, which locks the session right away or after the chosen time.
// - Coming back asks the server whether the session is still unlocked; if not, the lock screen
//   opens with a full page load, so nothing from before stays in memory.
// - While the app is locked, the offline cache keeps no pages with data (see service-worker.ts).
import { LOCK_PATH, LOCKED_ENTRY_PATH, lockDelayMs, type LockAfter } from '#lib/app-lock.ts';

const HEARTBEAT_MS = 4 * 60_000;
/** Cache of the lock screen and the offline booking entry (no existing data on them). */
export const ENTRY_CACHE = 'entry';
/** Where the service worker reads whether the lock is on. */
export const LOCK_MODE_KEY = '/__lock-mode';

function cover(on: boolean) {
	if (on) document.documentElement.dataset.covered = '1';
	else delete document.documentElement.dataset.covered;
}

/** Fired right before the lock screen replaces the page: last chance to keep a started form. */
export const BEFORE_LOCK_EVENT = 'finanzen:before-lock';

export function goToLockScreen() {
	cover(true);
	window.dispatchEvent(new Event(BEFORE_LOCK_EVENT));
	const here = location.pathname + location.search;
	location.replace(`${LOCK_PATH}?redirectTo=${encodeURIComponent(here)}`);
}

async function stillUnlocked(): Promise<boolean | null> {
	try {
		const response = await fetch('/api/sperre/fortsetzen', { method: 'POST' });
		if (!response.ok) return null;
		return !((await response.json()) as { locked?: boolean }).locked;
	} catch {
		return null; // offline
	}
}

/** Tells the service worker (via the cache) whether the lock is on, and warms the lock pages. */
async function syncOfflineCache(enabled: boolean) {
	if (!('caches' in window)) return;
	try {
		const cache = await caches.open(ENTRY_CACHE);
		await cache.put(LOCK_MODE_KEY, new Response(enabled ? 'on' : 'off'));
		if (!enabled) {
			// not used without the lock; kept, they would hold on to files of old app versions
			await Promise.all([LOCK_PATH, LOCKED_ENTRY_PATH].map((path) => cache.delete(path)));
			return;
		}
		// pages with data must not be readable offline while the app is locked
		await caches.delete('pages');
		for (const path of [LOCK_PATH, LOCKED_ENTRY_PATH]) {
			const response = await fetch(path, { credentials: 'same-origin' });
			if (response.ok && !response.redirected) await cache.put(path, response);
		}
	} catch {
		// offline or storage not available: try again next time
	}
}

/** Starts the lock for the running app. Returns a clean-up function. */
export function setupAppLock(setting: LockAfter): () => void {
	const delay = lockDelayMs(setting);
	void syncOfflineCache(delay !== null);
	if (delay === null) return () => cover(false);

	let hiddenAt: number | null = null;
	let leaving = false;
	const standalone = matchMedia('(display-mode: standalone)').matches;

	const pause = () => {
		cover(true);
		hiddenAt ??= Date.now();
		// Leaving the page for good (reload, full page load) also reports "hidden"; the server
		// treats the next page load as opening the app anyway (lock.ts, isFreshStart).
		if (!leaving) navigator.sendBeacon?.('/api/sperre/pause');
	};
	const onPageHide = (event: PageTransitionEvent) => {
		if (!event.persisted) leaving = true;
		pause();
	};
	const resume = async () => {
		leaving = false;
		const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
		hiddenAt = null;
		if (away > 0 && away >= delay) return goToLockScreen();
		const unlocked = await stillUnlocked();
		if (unlocked === false) return goToLockScreen();
		cover(false);
	};
	const onVisibility = () => {
		if (document.visibilityState === 'hidden') pause();
		else void resume();
	};
	// In the installed app, a pulled-down Control Center or notification also hides the content.
	const onBlur = () => standalone && cover(true);
	const onFocus = () => standalone && hiddenAt === null && cover(false);
	const heartbeat = setInterval(async () => {
		if (document.visibilityState !== 'visible') return;
		if ((await stillUnlocked()) === false) goToLockScreen();
	}, HEARTBEAT_MS);

	document.addEventListener('visibilitychange', onVisibility);
	window.addEventListener('pagehide', onPageHide);
	window.addEventListener('pageshow', onVisibility);
	window.addEventListener('blur', onBlur);
	window.addEventListener('focus', onFocus);
	return () => {
		clearInterval(heartbeat);
		document.removeEventListener('visibilitychange', onVisibility);
		window.removeEventListener('pagehide', onPageHide);
		window.removeEventListener('pageshow', onVisibility);
		window.removeEventListener('blur', onBlur);
		window.removeEventListener('focus', onFocus);
		cover(false);
	};
}
