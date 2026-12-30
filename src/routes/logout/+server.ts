import { redirect } from '@sveltejs/kit';
import { clearSessionCookie } from '#lib/server/auth/cookies.ts';
import { deleteSession, SESSION_COOKIE } from '#lib/server/auth/sessions.ts';
import { getDb } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ cookies }) => {
	const token = cookies.get(SESSION_COOKIE);
	if (token) deleteSession(getDb(), token);
	clearSessionCookie(cookies);
	redirect(303, '/login');
};
