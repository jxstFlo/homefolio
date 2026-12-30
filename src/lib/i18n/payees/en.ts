import type { de } from './de.ts';

export const en: typeof de = {
	chooseTwo: 'Please choose at least two payees.',
	merged: (bookings: string | number) => `Merged. ${bookings} changed`,
	empty: 'No payees yet',
	emptyHint:
		'As soon as you enter transactions with a payee, they appear here with the number of transactions.',
	all: 'All payees',
	hint: 'Tap two or more spellings of the same payee (e.g. “McDonalds” and “McDonald’s”) and merge them. All their transactions then get the same name.',
	choosePair: 'Choose two payees',
	merge: (count: string | number) => `Merge ${count}`,
	whichName: 'Which name should stay?',
	getThisName: (bookings) => `${bookings} will get this name.`
};
