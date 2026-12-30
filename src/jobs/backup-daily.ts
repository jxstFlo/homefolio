import { createBackup, pruneBackups, type BackupKind } from '#lib/db/backup.ts';
import type { Db } from '#lib/db/client.ts';
import { t } from '#lib/i18n/jobs/index.ts';

export interface BackupJobOptions {
	backupDir: string;
	retentionDays: number;
	kind?: BackupKind;
	now?: Date;
}

/** Writes a backup and removes backups that are older than the retention period. */
export function backupJob(db: Db, options: BackupJobOptions): string {
	const backup = createBackup(db.$client, options.backupDir, options.kind ?? 'auto', options.now);
	const deleted = pruneBackups(options.backupDir, options.retentionDays, options.now);
	return deleted.length > 0
		? `${t.backupCreated(backup.name)}, ${t.oldBackupsDeleted(deleted.length)}`
		: t.backupCreated(backup.name);
}
