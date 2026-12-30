import { plural } from '../texts.ts';
import type { de } from './de.ts';

export const en: typeof de = {
	rateUntil: (rate, day) => `${rate} until ${day}`,
	then: ', then ',
	afterwards: 'afterwards',
	segment: (days, rate) => `${plural(days, 'day', 'days')} at ${rate}`,
	promo: 'Promotional rate',
	promoRate: (rate) => `${rate} promotional rate`,

	// Rates and credits
	dayTaken: 'There already is a rate from this day on. Tap it to change it.',
	endBeforeStart: 'The end is before the start.',
	overlaps: (from: string, until: string) =>
		`Overlaps with the promotional rate from ${from} until ${until}.`,

	// Messages
	noInterest: 'This account gets no interest.',
	rateGone: 'This interest rate no longer exists.',
	normalRateNeeded: 'Please enter the normal rate afterwards, e.g. 1.25.',
	alreadyPaid: 'Interest is already booked for this time. What should happen to it?',
	alreadyPaidSeveral:
		'Interest is already booked several times for this period. What should happen to it?',

	// Pages
	rateDeleted: 'Interest rate deleted',
	new: 'New interest rate',
	empty: 'No interest rate yet',
	emptyHint: 'Enter what your bank pays. The app then credits the interest by itself.',
	enter: 'Enter interest rate',
	nextCreditExpected: (day: string) => `Next credit on ${day}, expected`,
	parts: 'How the credit adds up',
	partsHint:
		'Calculated with today’s balance, for each day on its own. If money comes in or goes out, the amount changes.',
	rates: 'Interest rates',
	ratesHint:
		'Tap an interest rate to change it. Interest already booked only changes if you agree.',
	rateNotFound: 'Interest rate not found',
	promoEndNeeded: 'Please choose the end of the promotional rate.',
	validFromHint:
		'From this day on the new rate counts, the day before still has the old one. With 0 the bank pays no more interest from then on.',
	promoHintRate: (rate: string) =>
		`Afterwards ${rate} applies again. The app reminds you before the promotional rate ends.`,
	promoHint:
		'Afterwards the normal rate applies. The app reminds you before the promotional rate ends.',
	change: 'Change interest rate',
	delete: 'Delete interest rate',
	kind: 'Kind of interest rate',
	normal: 'Normal rate',
	perYear: 'Interest rate per year',
	validUntil: 'Applies until',
	lastDay: 'last day',
	rateAfter: 'Rate afterwards',
	alreadyBooked: 'Interest already booked',
	keepHint:
		'The transactions stay as they are. The new rate counts for everything that is not credited yet.',
	updateHint: 'The app changes exactly these transactions to the new amount.',
	booked: 'booked',
	newAmount: 'new',
	whatToDo: 'What should happen to the transactions?',
	keep: 'Keep them',
	update: 'Adjust them',
	deleteAsk: 'Delete interest rate?',
	deleteHint: 'Interest already booked stays as it is.'
};
