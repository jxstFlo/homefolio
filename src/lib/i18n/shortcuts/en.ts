import type { de } from './de.ts';

export const en: typeof de = {
	badKey: 'Access key is missing or invalid.',
	unreadable: 'The request could not be read.',
	notBooked: 'Not booked.',
	booked: (kind, amount, details) => `${kind} ${amount}${details && ` (${details})`} booked.`,
	amountMissing: 'Please enter an amount.',
	noAmount: (text) => `“${text}” is not an amount. Example: 12.50`,
	noSuchAccount: (name) => `There is no account “${name}”.`,
	accountFirst: 'Please add an account in the app first.',
	noSuchCategory: (name) => `There is no category “${name}”.`,

	// Payments with the phone. A shortcut on the iPhone may look for the German word "gebucht" before it
	// deletes its list, so every answer for payments that arrived contains it, and no other one does.
	noList:
		'No list of payments arrived. In the shortcut, check the field “zahlungen” and the text with the semicolons.',
	paymentBooked: (amount, details) => `${amount} booked (${details}) [gebucht].`,
	paymentsBooked: (count, total) => `${count} payments booked, ${total} in total [gebucht].`,
	oneOpen:
		'1 payment is not booked yet [ungebucht]. Please check it in the app under Transactions.',
	open: (count) =>
		`${count} payments are not booked yet [ungebucht]. Please check them in the app under Transactions.`,
	nothingNew: 'No new payments.'
};
