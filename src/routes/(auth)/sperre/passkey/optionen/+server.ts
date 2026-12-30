import { json } from '@sveltejs/kit';
import { authenticationOptions } from '#lib/server/auth/passkeys.ts';
import { getDb } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';
import { t as feedbackTexts } from '#lib/i18n/feedback/index.ts';

/** Unlocking with Face ID, step 1: a fresh challenge for the device. */
export const POST: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) return json({ error: feedbackTexts.notSignedIn }, { status: 401 });
	return json(await authenticationOptions(getDb(), url.origin));
};
