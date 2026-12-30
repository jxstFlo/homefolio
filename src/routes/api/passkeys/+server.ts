import { json } from '@sveltejs/kit';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { PasskeyError, verifyRegistration } from '#lib/server/auth/passkeys.ts';
import { getDb } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';
import { t as bookingsTexts } from '#lib/i18n/bookings/index.ts';

/** Step 2: the new passkey is checked and stored. */
export const POST: RequestHandler = async ({ locals, request, url }) => {
	let response: RegistrationResponseJSON;
	try {
		response = await request.json();
	} catch {
		return json({ error: bookingsTexts.invalidRequest }, { status: 400 });
	}
	try {
		await verifyRegistration(
			getDb(),
			locals.user!.id,
			response,
			url.origin,
			request.headers.get('user-agent')
		);
		return json({ ok: true }, { status: 201 });
	} catch (e) {
		if (e instanceof PasskeyError) return json({ error: e.message }, { status: 400 });
		throw e;
	}
};
