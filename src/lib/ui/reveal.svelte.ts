// Showing the amounts again while the app opens in privacy mode: Face ID first, the password as
// fallback (RevealSheet.svelte). This is a curtain against glances, not the lock of the app: the
// server checks Face ID and password, but the page already holds the amounts. What really keeps
// data back is the app lock (src/lib/server/auth/lock.ts).
import { privacy, rememberPrivacy, setPrivacy } from '#lib/privacy.svelte.ts';
import { ENTRY_CACHE } from './app-lock.ts';
import { passkeyMessage, passkeysSupported, unlockWithPasskey } from './passkeys.ts';
import { toast } from './toast.svelte.ts';
import { t } from '#lib/i18n/lock/index.ts';

interface PrivacyRules {
	/** Setting "Im Privatmodus öffnen". */
	openPrivate?: boolean;
	hasPasskeys?: boolean;
}

export const reveal = $state<{ open: boolean; busy: boolean; faceId: boolean; error?: string }>({
	open: false,
	busy: false,
	faceId: false
});
let afterwards: (() => void) | undefined;

/** The eye at the top right: hiding is at once, showing may need Face ID. */
export function toggleAmounts(rules: PrivacyRules): void {
	if (!privacy.on) hideAmounts(rules);
	else if (rules.openPrivate) void askToReveal(rules);
	else {
		setPrivacy(false);
		rememberPrivacy();
	}
}

export function hideAmounts({ openPrivate }: PrivacyRules): void {
	setPrivacy(true);
	if (!openPrivate) rememberPrivacy();
}

/** Shows the amounts after Face ID or the password; `then` runs only if that worked. */
export async function askToReveal({ hasPasskeys }: PrivacyRules, then?: () => void): Promise<void> {
	if (reveal.busy) return;
	if (!navigator.onLine) {
		toast(t.showNeedsConnection, { kind: 'error' });
		return;
	}
	afterwards = then;
	reveal.error = undefined;
	reveal.faceId = Boolean(hasPasskeys) && passkeysSupported();
	if (reveal.faceId) await revealWithFaceId();
	else reveal.open = true;
}

/** Cancelled or not possible on this device: the sheet offers the password and another try. */
export async function revealWithFaceId(): Promise<void> {
	if (reveal.busy) return;
	reveal.busy = true;
	reveal.error = undefined;
	try {
		await unlockWithPasskey(null);
		revealed();
	} catch (error) {
		reveal.error = passkeyMessage(error) ?? undefined;
		reveal.open = true;
	} finally {
		reveal.busy = false;
	}
}

export function revealed(): void {
	reveal.open = false;
	setPrivacy(false);
	afterwards?.();
	afterwards = undefined;
}

export function cancelReveal(): void {
	reveal.open = false;
	afterwards = undefined;
}

/** Coming back from the background is opening the app: hidden again. */
export function hideInBackground(): () => void {
	const onChange = () => {
		if (document.visibilityState === 'hidden') setPrivacy(true);
	};
	document.addEventListener('visibilitychange', onChange);
	return () => document.removeEventListener('visibilitychange', onChange);
}

const FORGOTTEN_KEY = '/__open-pages-forgotten';

/**
 * Pages kept for offline reading before the app opened in privacy mode would still show their
 * amounts. They are removed once; every page stored from now on is hidden.
 */
export async function forgetOpenPages(): Promise<void> {
	if (!('caches' in window)) return;
	try {
		const marks = await caches.open(ENTRY_CACHE);
		if (await marks.match(FORGOTTEN_KEY)) return;
		const pages = await caches.open('pages');
		for (const request of await pages.keys()) {
			const page = await pages.match(request);
			const html = page?.headers.get('content-type')?.includes('text/html');
			if (html && (await page!.text()).includes('data-privacy="off"')) await pages.delete(request);
		}
		await marks.put(FORGOTTEN_KEY, new Response('1'));
	} catch {
		// storage not available: try again next time
	}
}

/** The app no longer opens hidden: pages stored from now on may show amounts. */
export async function rememberOpenPages(): Promise<void> {
	if ('caches' in window)
		await caches
			.open(ENTRY_CACHE)
			.then((marks) => marks.delete(FORGOTTEN_KEY))
			.catch(() => undefined);
}
