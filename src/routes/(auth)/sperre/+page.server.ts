import { fail, redirect } from '@sveltejs/kit';
import { passkeys } from '#lib/db/schema.ts';
import { unlockSession } from '#lib/server/auth/lock.ts';
import { loginRateLimiter, tooManyAttempts } from '#lib/server/auth/rate-limit.ts';
import { verifyLogin } from '#lib/server/auth/users.ts';
import { getDb } from '#lib/server/db.ts';
import { loginSchema } from '#lib/validation/auth.ts';
import { safeRedirectTarget } from '#lib/validation/redirect.ts';
import type { Actions, PageServerLoad } from './$types';
import { t as authTexts } from '#lib/i18n/auth/index.ts';

/**
 * Lock screen. Shows no data at all, so it can also be kept for offline use; whether the
 * session is really locked is asked by the page itself (/api/sperre/fortsetzen).
 */
export const load: PageServerLoad = () => ({
	hasPasskeys: getDb().select({ id: passkeys.id }).from(passkeys).limit(1).get() !== undefined
});

export const actions: Actions = {
	/** Fallback without Face ID: the password unlocks this session. */
	password: async ({ request, url, locals, getClientAddress }) => {
		if (!locals.user || !locals.sessionId) redirect(303, '/login');
		const client = getClientAddress();
		const form = await request.formData();
		const parsed = loginSchema.safeParse({ password: form.get('password') });
		if (!parsed.success) return fail(400, { error: parsed.error.issues[0].message });
		const limit = loginRateLimiter.attempt(client);
		if (!limit.allowed) return fail(429, { error: tooManyAttempts(limit) });
		const db = getDb();
		const user = await verifyLogin(db, parsed.data.password);
		if (!user || user.id !== locals.user.id) {
			return fail(400, { error: authTexts.passwordWrong });
		}
		loginRateLimiter.reset(client);
		unlockSession(db, locals.sessionId);
		redirect(303, safeRedirectTarget(url.searchParams.get('redirectTo')));
	}
};
