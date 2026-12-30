import type { de } from './de.ts';

export const en: typeof de = {
	ended: 'ended',

	// Messages
	endBeforeStart: 'The end is before the start.',

	// Pages
	booked: 'Booked',
	skipped: 'Skipped',
	add: 'Add standing order',
	fixedCosts: 'Fixed costs',
	fixedCostsMonthly: 'Fixed costs per month,',
	waiting: 'Waiting for confirmation',
	waitingHint: 'Tap a transaction to book or skip it.',
	dueOn: (day: string) => `due on ${day}`,
	skip: 'Skip',
	empty: 'No standing orders yet',
	emptyHint:
		'Enter what comes or goes regularly: rent, salary, subscriptions, savings. The app then books it by itself on the due day.',
	all: 'All standing orders',
	subscription: 'Subscription',
	fixedByCategory: 'Fixed costs by category',
	cancelBy: (day: string) => `cancel by ${day}`,
	bookNow: 'Book now',
	one: 'Standing order',
	new: 'New standing order',
	delete: 'Delete standing order',
	amountHint:
		'If you change the amount here, it applies from today. Transactions already booked stay as they are.',
	plannedFrom: (day: string) => `From ${day}`,
	changeLater: 'Change the amount later',
	pastHint: 'If the first date is in the past, the transactions since then are added.',
	howOften: 'How often',
	firstOn: 'First transaction from',
	dayOfMonth: 'Day of the month',
	lastDayHint: '31 means: always on the last day of the month.',
	isSubscription: 'This is a subscription',
	cancelUntil: 'Cancel by',
	cancelHint: 'The overview reminds you in time.',
	active: 'Active',
	deleteAsk: 'Delete standing order?',
	deleteHint: 'Transactions already booked are kept.'
};
