import type { de } from './de.ts';

export const en: typeof de = {
	fromDay: (day) => `from ${day}:`,

	// Messages
	noPrice: (security: string | number, day: string) =>
		`Savings plan ${security}: no price available. Please enter the price of ${day} for this security.`,
	failed: (security: string | number, reason: string | number) =>
		`Savings plan ${security}: ${reason}`,

	// Pages
	oneWaiting: 'One purchase is waiting for your confirmation.',
	waiting: (count: string | number) => `${count} purchases are waiting for your confirmation.`,
	empty: 'No savings plans yet',
	emptyHint:
		'A savings plan enters a purchase automatically on its due day. The units follow from your amount and the last known price. You can correct them afterwards.',
	new: 'New savings plan',
	delete: 'Delete savings plan',
	amountHint:
		'If you change the amount here, it applies from today. Purchases already booked stay as they are.',
	amountEach: 'Amount per purchase',
	depot: 'Into which portfolio',
	payFrom: 'Pay from',
	noCounter: 'No counter booking',
	unitsHint:
		'The units follow from the amount and the last known price. If the real statement differs, simply correct the purchase under “Trades”.',
	firstOn: 'First purchase from',
	deleteAsk: 'Delete savings plan?',
	deleteHint: 'Purchases already booked are kept.'
};
