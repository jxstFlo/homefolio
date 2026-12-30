import { json } from '@sveltejs/kit';
import { APP_NAME } from '#lib/app-name.ts';
import { getDb } from '#lib/server/db.ts';
import { appOrigin } from '#lib/server/push/after-booking.ts';
import { broadcast } from '#lib/server/services/notifications.ts';
import { inLanguage } from '#lib/server/language.ts';
import { getSetting } from '#lib/server/settings.ts';
import type { RequestHandler } from './$types';
import { t } from '#lib/i18n/notifications/index.ts';

/** "Test-Mitteilung senden" in the settings. */
export const POST: RequestHandler = async () => {
	const db = getDb();
	const sent = await broadcast(
		db,
		{
			kind: 'test',
			key: new Date().toISOString(),
			title: APP_NAME,
			body: inLanguage(getSetting(db, 'language'), () => t.test),
			url: '/einstellungen'
		},
		{ origin: appOrigin() }
	);
	return json({ sent });
};
