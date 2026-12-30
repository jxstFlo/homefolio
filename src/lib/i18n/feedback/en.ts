import type { de } from './de.ts';

export const en: typeof de = {
	saved: 'Saved',
	notSaved: 'Not saved. Please check your input.',
	unreachable: 'Server not reachable. Your input is still here.',
	failed: 'That did not work. Please try again.',
	undo: 'Undo',
	bookingSaved: 'Transaction saved',
	bookingDeleted: 'Transaction deleted',
	bookingRestored: 'Transaction restored',
	bookingNotRestored: 'Could not be restored',
	bookedFromTemplate: 'Booked from template',
	balanceMatches: 'The balance is already correct',
	balanceAdjusted: 'Balance adjusted. The difference was booked as a correction',
	priceSaved: 'Price saved',
	pricesLoaded: 'Prices updated',
	locked: 'Locked',
	notSignedIn: 'Not signed in',
	requestTooLarge: 'The request is too large.'
};
