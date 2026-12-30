import { json } from '@sveltejs/kit';
import { registrationOptions } from '#lib/server/auth/passkeys.ts';
import { getDb } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';

/** Step 1 of setting up a passkey on this device (logged in only). */
export const POST: RequestHandler = async ({ locals, url }) => {
	return json(await registrationOptions(getDb(), locals.user!.id, url.origin));
};
