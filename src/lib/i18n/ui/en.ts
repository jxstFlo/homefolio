import type { de } from './de.ts';

export const en: typeof de = {
	cancel: 'Cancel',
	close: 'Close',
	closeInput: 'Close input',
	closeMessage: 'Close message',
	moreActions: 'More actions',
	backTo: (page) => `Back: ${page}`,
	showAmounts: 'Show amounts again',
	hideAmounts: 'Hide amounts',
	refreshing: 'Refreshing …',
	loading: 'Loading …',
	optional: 'optional',
	choose: 'Please choose',
	search: 'Search',
	nothingFound: 'Nothing found.',
	keys: {
		plus: 'Plus',
		minus: 'Minus',
		times: 'Times',
		dividedBy: 'Divided by',
		equals: 'Calculate',
		decimal: 'Decimal point',
		back: 'Backspace',
		clear: 'Clear',
		ok: 'OK'
	},
	error: {
		title: 'Error',
		notFound: 'This page does not exist.',
		notFoundHint: 'It may have been moved, or the link is out of date.',
		failed: 'Something went wrong.',
		failedHint: 'Please try again. Everything that was already saved is still there.',
		toOverview: 'Go to overview'
	}
};
