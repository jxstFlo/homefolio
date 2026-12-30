import { json } from '@sveltejs/kit';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { unlockSession } from '#lib/server/auth/lock.ts';
import { PasskeyError, verifyAuthentication } from '#lib/server/auth/passkeys.ts';
import { loginRateLimiter } from '#lib/server/auth/rate-limit.ts';
import { getDb } from '#lib/server/db.ts';
import { safeRedirectTarget } from '#lib/validation/redirect.ts';
import type { RequestHandler } from './$types';
import { t as feedbackTexts } from '#lib/i18n/feedback/index.ts';
import { t } from '#lib/i18n/auth/index.ts';
import { t as bookingsTexts } from '#lib/i18n/bookings/index.ts';

/** Step 2: the signed challenge comes back; on success this session is unlocked. */
export const POST: RequestHandler = async ({ request, url, locals, getClientAddress }) => {
	if (!locals.user || !locals.sessionId) {
		return json({ error: feedbackTexts.notSignedIn }, { status: 401 });
	}
	const client = getClientAddress();
	if (!loginRateLimiter.check(client).allowed) {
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
		if (userId !== locals.user.id) throw new PasskeyError(t.passkeyNotYours);
		loginRateLimiter.reset(client);
		unlockSession(db, locals.sessionId);
		return json({ redirect: safeRedirectTarget(body.redirectTo ?? null) });
	} catch (e) {
		if (!(e instanceof PasskeyError)) throw e;
		loginRateLimiter.recordFailure(client);
		return json({ error: e.message }, { status: 400 });
	}
};
