import type { de } from './de.ts';

export const en: typeof de = {
	missing: {
		name: 'Please enter a name.',
		bankName: 'Please enter the name of your bank.',
		accountName: 'Please enter a name for the account.'
	},
	tooLong: (max) => `${max} characters at most.`,
	choose: 'Please choose.',
	date: 'Please choose a valid date.',
	amount: 'Please enter an amount, e.g. 12.50.',
	amountTooLarge: '1 billion euros at most.',
	amountNotPositive: 'The amount must be greater than 0.',
	quantity: 'Please enter a quantity, e.g. 1.5.',
	price: 'Please enter a price, e.g. 123.45.',
	color: 'Please choose a colour.',
	unclear: (whole, point) => `Do you mean ${whole} or ${point}? Please write it without a comma.`,
	// Examples inside empty fields
	zero: '0.00',
	egEtf: 'e.g. MSCI World ETF',
	egIsin: 'e.g. IE00B4L5Y983',
	egTicker: 'e.g. EUNL.DE',
	egGoldTicker: 'e.g. 4GLD.DE',
	egAccount: 'e.g. Current account',
	egBank: 'e.g. ING',
	egFineness: 'optional, e.g. 999.9',
	egPremium: 'optional, e.g. 3',
	egPrice: 'e.g. 123.45',
	egAmount: 'e.g. 500.00',
	likeStart: 'like the start date',
	egRent: 'e.g. Rent',
	egCoinFee: 'e.g. 0.0005',
	egUnits: 'e.g. 1.5',
	egCoffee: 'e.g. Coffee',
	egRate: 'e.g. 2.5',
	egNextRate: 'e.g. 1.25'
};
