import { json } from '@sveltejs/kit';
import { ACTIVE_LEASE_MS, isUnlocked, setUnlockedUntil } from '#lib/server/auth/lock.ts';
import { validateSession, SESSION_COOKIE } from '#lib/server/auth/sessions.ts';
import { getDb } from '#lib/server/db.ts';
import { getSetting } from '#lib/server/settings.ts';
import type { RequestHandler } from './$types';

/**
 * The app is back in the foreground (or still open): is this session still unlocked? If yes,
 * it stays unlocked while the app is used. Only the server can answer – never the browser.
 */
export const POST: RequestHandler = ({ cookies }) => {
	const db = getDb();
	if (getSetting(db, 'lock_after') === 'aus') return json({ locked: false });
	const token = cookies.get(SESSION_COOKIE);
	const session = token ? validateSession(db, token) : null;
	if (!session || !isUnlocked(session)) return json({ locked: true });
	setUnlockedUntil(db, session.id, new Date(Date.now() + ACTIVE_LEASE_MS).toISOString());
	return json({ locked: false });
};
