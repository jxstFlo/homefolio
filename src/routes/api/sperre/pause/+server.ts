import { json } from '@sveltejs/kit';
import { lockDelayMs } from '#lib/app-lock.ts';
import { pausedUntil, setUnlockedUntil } from '#lib/server/auth/lock.ts';
import { validateSession, SESSION_COOKIE } from '#lib/server/auth/sessions.ts';
import { getDb } from '#lib/server/db.ts';
import { getSetting } from '#lib/server/settings.ts';
import type { RequestHandler } from './$types';

/**
 * The app went to the background (sent with `navigator.sendBeacon`). With "Sofort" the session
 * locks right now; otherwise it stays unlocked for at most the chosen time.
 */
export const POST: RequestHandler = ({ cookies, locals }) => {
	const db = getDb();
	const delay = lockDelayMs(getSetting(db, 'lock_after'));
	const token = cookies.get(SESSION_COOKIE);
	const session = token ? validateSession(db, token) : null;
	if (delay === null || !session || !locals.sessionId) return json({ ok: true });
	const until = pausedUntil(session, delay);
	if (until !== null) setUnlockedUntil(db, session.id, delay === 0 ? null : until);
	return json({ ok: true });
};
