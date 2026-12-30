import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { deviceLabelFromUserAgent } from '#lib/server/auth/sessions.ts';
import { getDb } from '#lib/server/db.ts';
import { isPushEndpoint } from '#lib/server/push/webpush.ts';
import {
	hasPushSubscription,
	removePushSubscription,
	savePushSubscription,
	vapidKeys
} from '#lib/server/services/notifications.ts';
import type { RequestHandler } from './$types';
import { t } from '#lib/i18n/notifications/index.ts';

/** Unpadded base64url with a fixed number of characters. */
const base64url = (length: number) => z.string().regex(new RegExp(`^[A-Za-z0-9_-]{${length}}$`));
const subscriptionSchema = z.object({
	endpoint: z.string().max(1000).refine(isPushEndpoint),
	// 65 and 16 bytes (RFC 8291)
	keys: z.object({ p256dh: base64url(87), auth: base64url(22) })
});

/** Public key the device needs to subscribe, and whether this device is registered. */
export const GET: RequestHandler = ({ url }) => {
	const db = getDb();
	const endpoint = url.searchParams.get('endpoint');
	return json({
		publicKey: vapidKeys(db).publicKey,
		registered: endpoint ? hasPushSubscription(db, endpoint) : false
	});
};

/** This device wants notifications. */
export const POST: RequestHandler = async ({ request }) => {
	const parsed = subscriptionSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) return json({ error: t.invalidDevice }, { status: 400 });
	savePushSubscription(
		getDb(),
		{ endpoint: parsed.data.endpoint, ...parsed.data.keys },
		deviceLabelFromUserAgent(request.headers.get('user-agent'))
	);
	return json({ ok: true }, { status: 201 });
};

/** This device no longer wants notifications. */
export const DELETE: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null;
	if (typeof body?.endpoint === 'string') removePushSubscription(getDb(), body.endpoint);
	return json({ ok: true });
};
