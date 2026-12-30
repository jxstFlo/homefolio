import { t } from '#lib/i18n/lock/index.ts';

/**
 * App lock (Face ID / password before any financial data is shown), shared by server and
 * browser. The lock state lives on the server, per session – see src/lib/server/auth/lock.ts.
 */
export const LOCK_AFTER_VALUES = ['sofort', '1', '5', 'aus'] as const;
export type LockAfter = (typeof LOCK_AFTER_VALUES)[number];

export const LOCK_AFTER_LABELS: Record<LockAfter, string> = {
	get sofort() {
		return t.atOnce;
	},
	get '1'() {
		return t.afterOneMinute;
	},
	get '5'() {
		return t.afterFiveMinutes;
	},
	get aus() {
		return t.off;
	}
};

/** How long the app may stay in the background without locking; null = lock is off. */
export function lockDelayMs(setting: LockAfter): number | null {
	if (setting === 'aus') return null;
	if (setting === 'sofort') return 0;
	return Number(setting) * 60_000;
}

/** Where the lock screen lives. */
export const LOCK_PATH = '/sperre';
/** Booking entry that works on the lock screen when offline (no existing data on it). */
export const LOCKED_ENTRY_PATH = '/sperre/buchung';
