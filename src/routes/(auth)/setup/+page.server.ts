import { fail, redirect } from '@sveltejs/kit';
import { setSessionCookie } from '#lib/server/auth/cookies.ts';
import { loginRateLimiter } from '#lib/server/auth/rate-limit.ts';
import { createSession } from '#lib/server/auth/sessions.ts';
import { createUser, UserAlreadyExistsError } from '#lib/server/auth/users.ts';
import { getDb } from '#lib/server/db.ts';
import { setupSchema } from '#lib/validation/auth.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ request, cookies, url }) => {
		const form = await request.formData();
		const parsed = setupSchema.safeParse({
			password: form.get('password'),
			passwordConfirm: form.get('passwordConfirm')
		});
		if (!parsed.success) {
			const messageFor = (field: string) =>
				parsed.error.issues.find((issue) => issue.path[0] === field)?.message;
			return fail(400, {
				errors: {
					password: messageFor('password'),
					passwordConfirm: messageFor('passwordConfirm')
				}
			});
		}

		const db = getDb();
		let user: { id: string };
		try {
			user = await createUser(db, parsed.data.password);
		} catch (error) {
			if (error instanceof UserAlreadyExistsError) redirect(303, '/login');
			throw error;
		}

		loginRateLimiter.clear();
		const session = createSession(db, user.id, request.headers.get('user-agent'));
		setSessionCookie(cookies, url, session.token, session.expiresAt);
		// Step 2 of the first-run assistant: first bank and account.
		redirect(303, '/erststart');
	}
};
