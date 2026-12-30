import type { de } from './de.ts';

export const en: typeof de = {
	ringOver: (name, amount, budget) => `${name}: ${amount} over the budget of ${budget}`,
	ringLeft: (name, amount, budget) => `${name}: ${amount} left of ${budget}`,
	carried: (amount) => `incl. ${amount} carried over`,
	spentOf: (spent, available) => `${spent} of ${available}`,
	usedUp: (name) => `${name} used`,
	exception: 'Exception',
	over: 'over',
	left: 'left',
	perDay: (amount: string) => `${amount} per day`,
	exists: 'There already is a budget for this category.',

	// Pages
	chooseMonth: 'Choose month',
	previousMonth: 'Previous month',
	nextMonth: 'Next month',
	toCurrentMonth: 'Go to the current month',
	empty: 'No budgets yet',
	emptyHint:
		'Set how much you want to spend on a category each month. The app shows how much is left and warns you from 80%.',
	total: 'All budgets together',
	overspent: 'overspent',
	of: (amount: string) => `of ${amount}`,
	allUsed: 'All budgets used',
	byCategory: 'Budgets by category',
	hint: 'Orange from 80%, red from 100%. Tap a budget to change it.',
	notFound: 'Budget not found',
	title: (name: string | number) => `Budget ${name}`,
	delete: 'Delete budget',
	orders: 'Standing orders in this budget',
	ordersOver: (month: string | number) => `In ${month} they alone cost more than your budget.`,
	inMonth: (month: string | number) => `In ${month}`,
	newAmountFrom: (day: string) => `new amount from ${day}`,
	insteadOf: 'instead of',
	everyMonth: 'Every month',
	perMonth: 'Amount per month',
	rollover: 'Carry what is left over to the next month',
	onlyIn: (month: string | number) => `Only in ${month}`,
	exceptionHint:
		'You can set a different amount for a single month, for example more in the month of your holidays. Empty the field and save to remove the exception.',
	thisMonth: 'Amount in this month',
	saveException: 'Save exception',
	deleteAsk: 'Delete budget?',
	new: 'New budget',
	allTaken: 'Every expense category already has a budget.',
	validFrom: (month: string | number) => `Applies to every month from ${month}.`
};
