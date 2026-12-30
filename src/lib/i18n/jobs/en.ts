import { plural } from '../texts.ts';
import type { de } from './de.ts';

export const en: typeof de = {
	backupCreated: (file) => `${file} created`,
	oldBackupsDeleted: (count) => `${plural(count, 'old backup', 'old backups')} deleted`,
	booked: (count) => `${count} booked`,
	noted: (count) => `${count} waiting for confirmation`,
	plansExecuted: (count) => `${plural(count, 'savings plan', 'savings plans')} executed`,
	cardsSettled: (count) => `${plural(count, 'credit card', 'credit cards')} settled`,
	interestBooked: (count) => `${plural(count, 'interest payment', 'interest payments')} booked`,
	valuesSaved: (count) => `${plural(count, 'daily value', 'daily values')} saved`,
	noDevice: 'No device is set up for notifications.',
	nothingNew: 'Nothing new.',
	sent: (count) => `${plural(count, 'notification', 'notifications')} sent.`
};
