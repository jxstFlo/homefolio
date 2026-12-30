import type { de } from './de.ts';

export const en: typeof de = {
	// New amounts from a date on (standing orders, savings plans)
	run: 'purchase',
	booking: 'transaction',
	change: 'Change amount',
	new: 'New amount',
	all: 'Amounts',
	delete: 'Delete amount',
	firstRun: (what: string | number, day: string) =>
		`The ${what} on ${day} is the first one with the new amount. What is already booked stays as it is.`,
	bookedStays: 'What is already booked stays as it is.',
	deleteAsk: 'Delete amount?',
	deleteHint: 'Transactions already booked stay as they are.',
	deleted: 'Amount deleted',
	today: 'Amount today',
	emptyHint:
		'Will it cost more or less? Tap “+” at the top and enter from when the new amount applies.',
	hint: 'Each transaction gets the amount that applies on its day. Those already booked stay as they are.',
	current: 'Current amount',
	first: 'First amount',
	entryGone: 'This entry no longer exists.',
	amountGone: 'This amount no longer exists.',
	afterFirst: 'The date must be after the first transaction.',
	alreadyEnded: 'Everything has already ended by then.',
	dayTaken: 'There already is a new amount for this day.',
	orderNotFound: 'Standing order not found',
	planNotFound: 'Savings plan not found',
	notFound: 'Amount not found'
};
