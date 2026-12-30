import { passkeys } from '#lib/db/schema.ts';
import { getDb } from '#lib/server/db.ts';
import { getEnv } from '#lib/server/env.ts';
import { backupNotice } from '#lib/server/services/backup-watch.ts';
import { badgeCount } from '#lib/server/services/notifications.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ url }) => {
	// re-run on every page change, so the number on the app icon stays current
	void url.pathname;
	const db = getDb();
	return {
		pendingCount: badgeCount(db),
		backupNotice: backupNotice(db, getEnv().backupDir),
		hasPasskeys: db.select({ id: passkeys.id }).from(passkeys).limit(1).get() !== undefined
	};
};
