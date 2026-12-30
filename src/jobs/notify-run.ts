import type { Db } from '#lib/db/client.ts';
import { APP_TIME_ZONE, toIsoDate } from '#lib/dates.ts';
import { appOrigin } from '#lib/server/push/after-booking.ts';
import type { FetchLike } from '#lib/server/push/webpush.ts';
import { backupNotifications } from '#lib/server/services/backup-watch.ts';
import { runNotifications } from '#lib/server/services/notifications.ts';

/**
 * Every 15 minutes during the day; the daily messages (standing orders, backup) come from
 * 8 o'clock on.
 */
export function notifyJob(
	db: Db,
	backupDir: string,
	options: { now?: Date; fetchImpl?: FetchLike } = {}
): Promise<string> {
	const now = options.now ?? new Date();
	const hour = Number(
		new Intl.DateTimeFormat('de-DE', { hour: 'numeric', hour12: false, timeZone: APP_TIME_ZONE })
			.format(now)
			.replace(/\D/g, '')
	);
	return runNotifications(db, toIsoDate(now), {
		origin: appOrigin(),
		now,
		fetchImpl: options.fetchImpl,
		includeRecurring: hour >= 8,
		extra: hour >= 8 ? backupNotifications(db, backupDir, now) : []
	});
}
