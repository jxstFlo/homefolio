import { json, redirect, type RequestEvent } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { clearSessionCookie, setSessionCookie } from '#lib/server/auth/cookies.ts';
import { DEFAULT_APP_ICON, ICON_VERSION } from '#lib/app-icon.ts';
import { LOCK_PATH } from '#lib/app-lock.ts';
import {
	allowedWhileLocked,
	isDocumentLoad,
	isDownload,
	extendedLease,
	isFreshStart,
	isUnlocked,
	lockSession,
	setUnlockedUntil
} from '#lib/server/auth/lock.ts';
import { SESSION_COOKIE, validateSession, type ActiveSession } from '#lib/server/auth/sessions.ts';
import { hasUser } from '#lib/server/auth/users.ts';
import { t } from '#lib/i18n/feedback/index.ts';
import { DEFAULT_LANGUAGE } from '#lib/i18n/language.ts';
import { PRIVACY_COOKIE } from '#lib/privacy-cookie.ts';
import { getDb } from '#lib/server/db.ts';
import { inLanguage, requestLanguage } from '#lib/server/language.ts';
import { bodyLimitError } from '#lib/server/request-size.ts';
import { getSetting } from '#lib/server/settings.ts';
import { accentStyle } from '#lib/ui/accent.ts';
import { startup } from '#lib/server/startup.ts';

const SETUP_PATHS = ['/setup', '/erststart'];

export const init: ServerInit = () => {
	if (!building) startup();
};

/**
 * App lock: while the session is locked, no financial data leaves the server – pages lead to
 * the lock screen, the API answers 423. A full page load (the app is opened again) locks too.
 * Returns a response when the request must not go through.
 */
function appLock(event: RequestEvent, session: ActiveSession): Response | undefined {
	const db = getDb();
	const lockAfter = getSetting(db, 'lock_after');
	event.locals.lockAfter = lockAfter;
	if (lockAfter === 'aus') return;
	const path = event.url.pathname;
	if (allowedWhileLocked(path)) return;

	const now = new Date();
	let unlocked = isUnlocked(session, now);
	if (
		unlocked &&
		!isDownload(path) &&
		isDocumentLoad(event.request) &&
		isFreshStart(session, now)
	) {
		lockSession(db, session.id);
		unlocked = false;
	}
	if (!unlocked) {
		if (path.startsWith('/api/')) return json({ error: t.locked, locked: true }, { status: 423 });
		const target = path + event.url.search;
		redirect(303, `${LOCK_PATH}?redirectTo=${encodeURIComponent(target)}`);
	}
	const lease = extendedLease(session, now);
	if (lease) setUnlockedUntil(db, session.id, lease);
}

export const handle: Handle = (input) => {
	const { event } = input;
	// Health check for Docker: no login, no database access needed by the caller.
	event.locals.language =
		event.url.pathname === '/healthz'
			? DEFAULT_LANGUAGE
			: requestLanguage(
					event.request.method,
					event.url.pathname,
					event.cookies,
					getSetting(getDb(), 'language')
				);
	return inLanguage(event.locals.language, () => respond(input));
};

const respond: Handle = async ({ event, resolve }) => {
	const path = event.url.pathname;
	event.locals.user = null;
	event.locals.sessionId = null;
	event.locals.theme = 'auto';
	event.locals.accent = null;
	event.locals.appIcon = DEFAULT_APP_ICON;
	event.locals.lockAfter = 'aus';
	event.locals.openPrivate = false;
	// The choice of this device; counts only while the app does not open in privacy mode (below).
	event.locals.privacy = event.cookies.get(PRIVACY_COOKIE) === '1';

	if (path === '/healthz') return resolve(event);

	const db = getDb();
	event.locals.theme = getSetting(db, 'theme');
	event.locals.accent = getSetting(db, 'accent_color');
	event.locals.appIcon = getSetting(db, 'app_icon');
	event.locals.openPrivate = getSetting(db, 'open_private');
	// not while setting the app up: the first balance is just being typed in
	if (event.locals.openPrivate && !SETUP_PATHS.includes(path)) event.locals.privacy = true;

	const token = event.cookies.get(SESSION_COOKIE);
	let session: ActiveSession | null = null;
	if (token) {
		session = validateSession(db, token);
		if (session) {
			event.locals.user = { id: session.userId };
			event.locals.sessionId = session.id;
			if (session.refreshed) setSessionCookie(event.cookies, event.url, token, session.expiresAt);
		} else {
			clearSessionCookie(event.cookies);
		}
	}

	const loggedIn = event.locals.user !== null;
	const tooLarge = bodyLimitError(event, loggedIn);
	if (tooLarge) return json({ error: t.requestTooLarge }, { status: tooLarge });
	// Passkey sign-in happens before there is a session; the shortcut API brings its own key.
	const openPath = path.startsWith('/login/') || path.startsWith('/api/kurzbefehl/');
	if (!hasUser(db)) {
		// First run: everything leads to the setup page.
		if (path !== '/setup') redirect(303, '/setup');
	} else if (path === '/setup') {
		redirect(303, loggedIn ? '/' : '/login');
	} else if (!loggedIn && path !== '/login' && !openPath) {
		if (path.startsWith('/api/')) {
			return json({ error: t.notSignedIn }, { status: 401 });
		}
		const target = path + event.url.search;
		redirect(303, target === '/' ? '/login' : `/login?redirectTo=${encodeURIComponent(target)}`);
	} else if (loggedIn && path === '/login') {
		redirect(303, '/');
	} else if (session) {
		const locked = appLock(event, session);
		if (locked) return locked;
	}

	const response = await resolve(event, {
		transformPageChunk: ({ html }) =>
			html
				.replaceAll('%app.language%', event.locals.language)
				.replace('%app.theme%', event.locals.theme)
				.replaceAll('%app.icon%', event.locals.appIcon)
				.replaceAll('%app.icon-version%', String(ICON_VERSION))
				.replace('%app.accent%', accentStyle(event.locals.accent))
				.replace('%app.privacy%', event.locals.privacy ? 'on' : 'off')
	});
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('Referrer-Policy', 'same-origin');
	// for the service worker, which cannot read the settings
	response.headers.set('Content-Language', event.locals.language);
	// Personal finance data must never end up in shared caches.
	if (!response.headers.has('Cache-Control')) response.headers.set('Cache-Control', 'no-store');
	return response;
};
