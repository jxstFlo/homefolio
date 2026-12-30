import { eq } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { sessions } from '#lib/db/schema.ts';

/**
 * Server side of the app lock. A session may only receive financial data while
 * `unlocked_until` lies in the future. The browser reports when the app goes to the background
 * (`pause`) and comes back (`resume`); the server decides – the browser cannot unlock itself.
 */

/** While the app is in use, every request keeps it unlocked for this long. */
export const ACTIVE_LEASE_MS = 10 * 60_000;
/** A full page load later than this after unlocking counts as opening the app again. */
export const FRESH_START_GRACE_MS = 20_000;

export interface LockFields {
	unlockedUntil: string | null;
	unlockedAt: string | null;
}

export function isUnlocked(session: LockFields, now: Date = new Date()): boolean {
	return (
		session.unlockedUntil !== null && new Date(session.unlockedUntil).getTime() > now.getTime()
	);
}

/**
 * A full page load (cold start of the app, reload) locks again – unless it comes right after
 * unlocking (the lock screen sends the user back to where they were).
 */
export function isFreshStart(session: LockFields, now: Date = new Date()): boolean {
	if (!session.unlockedAt) return true;
	return now.getTime() - new Date(session.unlockedAt).getTime() > FRESH_START_GRACE_MS;
}

/** A real page load in the browser (not a data request of the running app, not a fetch). */
export function isDocumentLoad({ method, headers }: Pick<Request, 'method' | 'headers'>): boolean {
	if (method !== 'GET') return false;
	// Not Sec-Fetch-Dest: once the service worker passes the page load on, it says "empty".
	const mode = headers.get('sec-fetch-mode');
	if (mode) return mode === 'navigate';
	return (headers.get('accept') ?? '').includes('text/html');
}

/** New expiry while the app is used, or null when nothing needs to be written yet. */
export function extendedLease(session: LockFields, now: Date = new Date()): string | null {
	if (!isUnlocked(session, now)) return null;
	const left = new Date(session.unlockedUntil!).getTime() - now.getTime();
	if (left > ACTIVE_LEASE_MS / 2) return null;
	return new Date(now.getTime() + ACTIVE_LEASE_MS).toISOString();
}

/** Expiry after going to the background: never later than before, at most `delayMs` from now. */
export function pausedUntil(
	session: LockFields,
	delayMs: number,
	now: Date = new Date()
): string | null {
	if (!isUnlocked(session, now)) return null;
	const limit = now.getTime() + delayMs;
	const current = new Date(session.unlockedUntil!).getTime();
	return new Date(Math.min(limit, current)).toISOString();
}

export function unlockSession(db: Db, sessionId: string, now: Date = new Date()): void {
	db.update(sessions)
		.set({
			unlockedUntil: new Date(now.getTime() + ACTIVE_LEASE_MS).toISOString(),
			unlockedAt: now.toISOString()
		})
		.where(eq(sessions.id, sessionId))
		.run();
}

export function lockSession(db: Db, sessionId: string): void {
	db.update(sessions).set({ unlockedUntil: null }).where(eq(sessions.id, sessionId)).run();
}

export function setUnlockedUntil(db: Db, sessionId: string, until: string | null): void {
	db.update(sessions).set({ unlockedUntil: until }).where(eq(sessions.id, sessionId)).run();
}

/**
 * Files saved from the open app. Safari requests them like a page; without this exception the app
 * would lock and Safari would save the lock screen as the file. A locked session gets no file.
 */
export function isDownload(path: string): boolean {
	return path === '/einstellungen/backup' || path.startsWith('/einstellungen/export/');
}

/** Paths that work while the app is locked (lock screen, sign-in/out, Siri shortcut). */
export function allowedWhileLocked(path: string): boolean {
	return (
		path === '/sperre' ||
		path.startsWith('/sperre/passkey') ||
		path.startsWith('/api/sperre/') ||
		path === '/logout' ||
		path === '/login' ||
		path.startsWith('/login/') ||
		path.startsWith('/api/kurzbefehl/') ||
		path === '/healthz'
	);
}
