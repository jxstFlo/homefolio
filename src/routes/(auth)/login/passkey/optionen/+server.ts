import { json } from '@sveltejs/kit';
import { authenticationOptions } from '#lib/server/auth/passkeys.ts';
import { getDb } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';

/** Step 1 of signing in with a passkey: a fresh challenge for the device. */
export const POST: RequestHandler = async ({ url }) => {
	return json(await authenticationOptions(getDb(), url.origin));
};
