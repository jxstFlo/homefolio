import type { de } from './de.ts';

export const en: typeof de = {
	in30Days: 'in 30 days',
	in6Months: 'in 6 months',
	onePayment: 'One payment with the iPhone is not booked yet.',
	payments: (count) => `${count} payments with the iPhone are not booked yet.`,
	onePending: 'One due transaction is waiting for your confirmation.',
	pending: (count) => `${count} due transactions are waiting for your confirmation.`,
	promoUntil: (day, rate) => `until ${day}, then ${rate}`,
	monthExpenses: 'Expenses this month',
	recent: 'Recent',
	upcoming: 'Coming up',

	// Page
	cancel: (name: string | number) => `Cancel ${name}`,
	sinceNewYear: 'since the start of the year',
	inOneYear: 'in one year',
	sinceStart: 'since the beginning',
	spent: 'spent',
	stillEmpty: 'still empty',
	noBookings: 'No transactions yet. Tap the +.',
	nothingDue: 'Nothing is due in the next 7 days.',
	promoEnds: (account: string | number) => `${account}: promotional rate ends`,
	advanceTax: (year: string | number) => `Tax on Vorabpauschale ${year}`,
	fromEstimated: (day: string) => `from ${day}, estimated`,
	termEnds: (account: string | number) => `${account}: term ends`,
	firstAccount: 'Add your first account',
	firstAccountHint:
		'Enter your current account with its current balance. Then you can enter transactions and see your wealth here.',
	withoutAdded: 'without newly added',
	withoutRemoved: 'without removed',
	netWorthCurve: 'Net worth over time',
	notices: 'Notices',
	glance: 'At a glance',
	edit: 'Edit overview',
	areas: 'Areas',
	areasHint:
		'Drag the handle to change the order. Your wealth with the curve always stays at the top.',
	budgets: 'Budgets on the overview',
	budgetsHint: 'The chosen budgets appear as rings, five in a row.'
};
