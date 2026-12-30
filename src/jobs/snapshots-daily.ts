import type { Db } from '#lib/db/client.ts';
import { toIsoDate } from '#lib/dates.ts';
import { rebuildSnapshots } from '#lib/server/services/snapshots.ts';
import { t } from '#lib/i18n/jobs/index.ts';

/** Stores the value of all accounts for the net worth history. */
export function snapshotsJob(db: Db, today: string = toIsoDate()): string {
	return t.valuesSaved(rebuildSnapshots(db, today));
}
