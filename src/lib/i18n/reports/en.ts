import type { de } from './de.ts';

export const en: typeof de = {
	ranges: { '1M': '1M', '6M': '6M', YTD: 'YTD', '1J': '1Y', Max: 'Max' },
	flowHub: 'Available',
	flowSaved: 'Saved',
	flowFromSavings: 'From savings',
	incomeSuffix: ' (income)',
	changeSince: (percent: string, day: string) => `${percent} since ${day}`,
	noIncome: 'no income',
	historyPeriod: 'Period of the curve',

	// Page
	month: 'Month',
	year: 'Year',
	changePeriod: 'Change period',
	back: 'Back',
	summary: 'Summary',
	spent: 'spent',
	received: 'received',
	balance: 'Balance',
	empty: 'Nothing to report yet',
	emptyHint:
		'As soon as you have entered income and expenses, you see here what your money goes into.',
	byCategory: 'Expenses by category',
	noExpenses: 'There are no expenses in this period.',
	byCategoryRing: 'Expenses by category as a ring chart',
	incomeAndExpenses: 'Income and expenses',
	last12Months: 'The last 12 months.',
	incomeAndExpensesMonthly: 'Income and expenses per month',
	flow: 'Money flow',
	flowHint: 'From your income to the categories, and what is left.',
	noBookings: 'There are no transactions in this period.',
	flowLabel: 'Money flow from income to expenses',
	savingsRateHint: 'Share of your income that was not spent.',
	savingsRateMonthly: 'Savings rate per month',
	trend: 'One category over time',
	trendOf: (name: string | number) => `${name} over time`,
	show: 'Show'
};
