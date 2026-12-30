import type { de } from './de.ts';

export const en: typeof de = {
	budgetOver: (name) => `Budget “${name}” exceeded`,
	budgetUsedUp: (name) => `Budget “${name}” used up`,
	budgetAlmost: (name) => `Budget “${name}” almost used up`,
	spentOf: (spent, available) => `${spent} of ${available} spent`,
	left: (amount) => `${amount} left`,
	ordersToday: 'Standing orders today',
	booked: (list) => `Booked: ${list}.`,
	oneWaiting: (name) => `“${name}” is waiting for your confirmation.`,
	waiting: (count) => `${count} transactions are waiting for your confirmation.`,
	promoEnds: (day) => `Promotional rate ends on ${day}`,
	promoText: (account, rate, day, next) => `${account}: ${rate} until ${day}, then ${next}.`,
	depositEnds: (day) => `Fixed-term deposit ends on ${day}`,
	depositText: (account, total) => `${account}: expected to be ${total} at the end.`,
	test: 'Notifications are set up. 👍',
	invalidDevice: 'Invalid registration.',
	deviceNotRegistered: 'The device could not be registered.'
};
