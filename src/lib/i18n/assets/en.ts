import type { de } from './de.ts';

export const en: typeof de = {
	units: { oz: 'Ounce', g: 'Gram', kg: 'Kilogram', piece: 'Piece' },
	short: { ounce: 'ounce', ounces: 'ounces', piece: 'unit', pieces: 'units' },
	metals: { gold: 'Gold', silver: 'Silver', platinum: 'Platinum', palladium: 'Palladium' },
	metalPrice: (metal) => `${metal} (price per ounce)`,

	// Overview
	cash: 'Accounts and cash',
	depots: 'Portfolios',
	crypto: 'Crypto',
	assets: 'Assets',
	assetsEmpty:
		'For example a car or a property. You enter the value by hand and update it whenever you like.',
	addAsset: 'Add asset',
	loans: 'Loans',
	loansEmpty:
		'Enter the remaining debt. If you repay with a standing order (a transfer to the loan), it goes down by itself.',
	addLoan: 'Add loan',
	composition: 'What it is made of',

	// Goals
	goals: 'Goals',
	goalsEmpty:
		'Set yourself a savings goal, for example “Emergency fund €10,000”. The app shows how far you are and when you will reach it at your current savings rate.',
	addGoal: 'Add goal',
	progressOf: (goal) => `${goal}, progress`,
	reached: 'reached',
	expectedBefore: 'at',
	expectedAfter: (date) => `per month, probably on ${date}`,
	noForecast: 'forecast follows after two weeks of data',
	notGrowing: 'the amount is not growing at the moment',
	targetDay: (date) => `goal ${date}`,
	neededBefore: ', needs',
	neededAfter: 'per month',
	goal: 'Goal',
	newGoal: 'New goal',
	deleteGoal: 'Delete goal',
	deleteGoalAsk: 'Delete goal?',
	goalMissing: 'Goal not found',
	goalNameExample: 'e.g. Emergency fund',
	goalAmount: 'Target amount',
	goalAmountExample: 'e.g. 10,000.00',
	untilWhen: 'By when',
	measuredBy: 'How is the goal measured?',
	measuredByHint:
		'Choose the accounts you use to save for it. Without a choice your whole net worth counts.',

	// One asset or loan
	back: 'Wealth',
	notFound: 'Not found',
	debt: 'Remaining debt',
	value: 'Value',
	entryDeleted: 'Entry deleted',
	quantityNeededLater: 'Not possible: a later sale needs this quantity.',
	updateDebt: 'Update remaining debt',
	updateValue: 'Update value',
	edit: 'Edit',
	purchaseOrSale: 'Purchase or sale',
	enterPrice: 'Enter price',
	currentState: 'Current state',
	loanNow: 'Loan, current remaining debt',
	assetNow: 'Asset, current value',
	ownValueToday:
		'Today the value you entered by hand counts. From tomorrow the value follows the price again.',
	followsPrice: (source, date) => `Follows the price of ${source} · as of ${date}`,
	noPriceYet: 'No price yet. It is being fetched. Until then the last value counts.',
	priceFetchOff: 'Fetching prices is switched off. Enter the price with “Enter price” in the menu.',

	// Price link
	priceLink: 'Linked to a price',
	priceSource: 'Price source',
	quantity: 'Quantity',
	fineness: 'Fineness',
	premium: 'Premium',
	discount: 'Discount',
	pricePer: (unit) => `Price per ${unit.toLowerCase()}`,
	quantityHint: (name) =>
		`A new quantity only counts from its day on, earlier values stay the same. Book what you pay or receive as a transfer between your account and “${name}”.`,
	purchase: 'Purchase',
	purchaseWithoutQuantity: 'Purchase: quantity is missing',
	saleWithoutQuantity: 'Sale: quantity is missing',
	transferOn: (date) => `Transfer on ${date}`,
	atStart: 'At the start',
	enterPurchaseOrSale: 'Enter purchase or sale',

	// Values entered by hand
	ownValues: 'Values entered by hand',
	history: 'History',
	startValue: 'Starting value',
	noneYet: 'None yet',
	followsDaily: 'The value follows the price every day.',
	debtHint:
		'Enter what is still owed according to your bank. The app deducts repayments that you book afterwards by itself.',
	valueLinkedHint:
		'Your value only counts for this day. On all other days the value follows the price.',
	valueHint: 'Enter what the asset is worth today, for example once a year.',

	// Sheets
	changeEntry: 'Change entry',
	changeOnly:
		'Only enter what is added or taken away, not the whole quantity. Book the payment as a transfer.',
	quantityExample: 'e.g. 1',
	ownPriceHint: 'A price entered by hand takes priority over the fetched one for its day.',
	converted: (currency) => `The price in ${currency} is converted with the ECB rate.`,
	priceIn: (currency, unit) => `Price in ${currency} per ${unit.toLowerCase()}`,

	// Problems
	noMinus: 'Please enter the amount without a minus sign.',
	quantityNeeded: 'Please enter a quantity greater than 0, e.g. 1 or 0.5.',
	otherUnit: 'This asset has purchases or sales in a different unit that cannot be converted.',
	quantityTooLarge: 'This quantity is too large.',
	lessThanNothing: (date) => `On ${date} there would then be less than nothing left.`,
	notLinked: 'This asset does not follow a price.',
	beforeStart: (date) =>
		`Please choose a date from ${date} on. This asset does not exist before that.`
};
