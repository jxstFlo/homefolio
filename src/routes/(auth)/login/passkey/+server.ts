import { json } from '@sveltejs/kit';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { setSessionCookie } from '#lib/server/auth/cookies.ts';
import { PasskeyError, verifyAuthentication } from '#lib/server/auth/passkeys.ts';
import { loginRateLimiter } from '#lib/server/auth/rate-limit.ts';
import { createSession } from '#lib/server/auth/sessions.ts';
import { getDb } from '#lib/server/db.ts';
import { safeRedirectTarget } from '#lib/validation/redirect.ts';
import type { RequestHandler } from './$types';
import { t } from '#lib/i18n/auth/index.ts';
import { t as bookingsTexts } from '#lib/i18n/bookings/index.ts';

/** Step 2: the signed challenge comes back; on success the device gets a session. */
export const POST: RequestHandler = async ({ request, url, cookies, getClientAddress }) => {
	const client = getClientAddress();
	const limit = loginRateLimiter.check(client);
	if (!limit.allowed) {
		return json({ error: t.tooManyAttemptsShort }, { status: 429 });
	}
	let body: { response?: AuthenticationResponseJSON; redirectTo?: string } | null;
	try {
		body = await request.json();
	} catch {
		return json({ error: bookingsTexts.invalidRequest }, { status: 400 });
	}
	if (!body?.response || typeof body.response.id !== 'string') {
		return json({ error: bookingsTexts.invalidRequest }, { status: 400 });
	}
	const db = getDb();
	try {
		const { userId } = await verifyAuthentication(db, body.response, url.origin);
		loginRateLimiter.reset(client);
		const session = createSession(db, userId, request.headers.get('user-agent'));
		setSessionCookie(cookies, url, session.token, session.expiresAt);
		return json({ redirect: safeRedirectTarget(body.redirectTo ?? null) });
	} catch (e) {
		if (!(e instanceof PasskeyError)) throw e;
		loginRateLimiter.recordFailure(client);
		return json({ error: e.message }, { status: 400 });
	}
};
