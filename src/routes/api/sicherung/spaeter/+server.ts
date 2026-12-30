import { getDb } from '#lib/server/db.ts';
import { snoozeCopyReminder } from '#lib/server/services/backup-watch.ts';
import type { RequestHandler } from './$types';

/** "Später" on the monthly reminder to download a copy of the backup. */
export const POST: RequestHandler = () => {
	snoozeCopyReminder(getDb());
	return new Response(null, { status: 204 });
};
