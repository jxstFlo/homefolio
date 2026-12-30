import { fail, redirect } from '@sveltejs/kit';
import { setSessionCookie } from '#lib/server/auth/cookies.ts';
import { loginRateLimiter, tooManyAttempts } from '#lib/server/auth/rate-limit.ts';
import { createSession } from '#lib/server/auth/sessions.ts';
import { verifyLogin } from '#lib/server/auth/users.ts';
import { getDb } from '#lib/server/db.ts';
import { loginSchema } from '#lib/validation/auth.ts';
import { safeRedirectTarget } from '#lib/validation/redirect.ts';
import { passkeys } from '#lib/db/schema.ts';
import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/auth/index.ts';

/** The Face ID button only appears once a passkey has been set up. */
export const load: PageServerLoad = () => ({
	hasPasskeys: getDb().select({ id: passkeys.id }).from(passkeys).limit(1).get() !== undefined
});

export const actions: Actions = {
	default: async ({ request, cookies, url, getClientAddress }) => {
		const client = getClientAddress();
		const form = await request.formData();
		const parsed = loginSchema.safeParse({ password: form.get('password') });
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0].message });
		}

		const limit = loginRateLimiter.attempt(client);
		if (!limit.allowed) return fail(429, { error: tooManyAttempts(limit) });

		const db = getDb();
		const user = await verifyLogin(db, parsed.data.password);
		if (!user) return fail(400, { error: t.passwordWrong });

		loginRateLimiter.reset(client);
		const session = createSession(db, user.id, request.headers.get('user-agent'));
		setSessionCookie(cookies, url, session.token, session.expiresAt);
		redirect(303, safeRedirectTarget(url.searchParams.get('redirectTo')));
	}
};
