import type { Db } from '#lib/db/client.ts';
import { toIsoDate } from '#lib/dates.ts';
import { runNotifications } from '#lib/server/services/notifications.ts';

/** Address of the app – the push service learns who sends (no personal data). */
export function appOrigin(): string {
	return process.env.ORIGIN || 'https://localhost';
}

/**
 * After a booking: check right away whether a budget warning is due. Runs in the background,
 * so saving is never slowed down; errors only end up in the log.
 */
export function notifyAfterBooking(db: Db): void {
	setTimeout(() => {
		runNotifications(db, toIsoDate(), { origin: appOrigin(), includeRecurring: false }).catch(
			(error) => console.error('[push] budget check failed:', error)
		);
	}, 0);
}
