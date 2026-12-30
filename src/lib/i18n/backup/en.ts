import type { de } from './de.ts';

export const en: typeof de = {
	// Notice at the top of the main screens, push message and settings
	notice: 'Backup',
	later: 'Later',
	remindInAMonth: 'Reminder in one month',
	diskFull: 'The storage on the server is full.',
	folderNotWritable: 'The app cannot write to the backup folder.',
	databaseDamaged: 'The database is damaged.',
	fileDamaged: (details) => `The backup is damaged: ${details}`,
	unreachable: 'Backups not reachable',
	folderNotReadable: 'The app cannot read the backup folder.',
	latest: (time) => `The latest backup is from ${time}.`,
	none: 'There is no backup yet.',
	failed: 'Backup failed',
	interrupted: 'The backup was interrupted.',
	outdated: 'No recent backup',
	missing: 'No backup available',
	nightlyMissed: 'The nightly backup did not run.',
	copyDue: 'Time for a copy',
	copyDueHint: 'Download a backup in case the server ever breaks down.',

	// Download and restore
	requestAgain: 'Please request the backup again in the settings.',
	wrongPassword: 'The password does not match this backup, or the file is damaged.',
	notABackup: 'This file is not a backup of this app.',
	damaged: 'The backup is damaged.',
	noUser: 'The backup does not contain a password and cannot be restored.',
	wrongVersion: 'The backup does not fit this version of the app. Your data is unchanged.',
	jsonHint: 'Amounts in cents, quantities in quintillionths (10^-18), prices in ten-thousandths.'
};
