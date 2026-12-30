import type { de } from './de.ts';

export const en: typeof de = {
	quantity: 'Quantity',
	units: 'Units',
	gives: (value) => `Gives ${value}`,
	givesUnits: (quantity) => `Gives ${quantity} units`,
	changeQuantity: (quantity) => `Change quantity to ${quantity}`,
	changeUnits: (quantity) => `Change units to ${quantity}`,

	// Kinds and list
	unitsAt: (quantity: string, price: string | number) => `${quantity} units${price}`,
	showAll: (count: string | number) => `Show all ${count}`,
	dividend: 'Dividend',
	fee: 'Fee',
	split: 'Split',
	deliveryIn: 'Transfer in',
	deliveryOut: 'Transfer out',
	received: 'Received',
	sent: 'Sent',
	stock: 'Share',
	fund: 'Fund',
	bond: 'Bond',
	crypto: 'Crypto',
	commodity: 'Commodity',
	notEnough: 'There are not that many units.',
	badSplit: 'Invalid split ratio.',
	points: (count: string) => `${count} points`,

	// Messages
	invalid: 'Invalid input',
	isinExists: 'There already is a security with this ISIN.',
	moreDecimals: 'There already are trades with more decimal places.',
	securityHasTrades: 'There are trades for this security. Delete them first.',
	depotNeeded: 'Please choose a portfolio or wallet.',
	securityNeeded: 'Please choose a security.',
	cashAccountGone: 'The account for the counter booking does not exist.',
	feesNegative: 'Fees must not be negative.',
	taxesNegative: 'Taxes must not be negative.',
	thisSecurity: 'this security',
	maxDecimals: (count: string | number, name: string | number) =>
		`At most ${count} decimal places for ${name}.`,
	noMatch: 'Units, price and amount do not match. Please check them.',
	twoOfThree: 'Please fill in two of the three fields units, price and amount.',
	unitsNeeded: 'The number of units must be greater than 0.',
	feeCoinNeeded: 'Please choose the currency of the fee.',
	ratioNeeded: 'Please enter the ratio, e.g. 4:1.',
	amountNeeded: 'Please enter an amount greater than 0.',
	notInDepot:
		'There are not that many units in the portfolio at this time (later sales count too).',
	neededLater:
		'Without this trade there would not be enough units for later sales. Delete the later sales first.',
	missing: 'Trade not found.',
	transferFixed: 'A transfer cannot be changed. Delete it and create it again.',
	onlyThere: (day: string, quantity: string) => `On ${day} there are only ${quantity} units there.`,
	otherWallet: 'Please choose a different wallet.',
	quantityNeeded: 'Please enter the quantity.',
	tooMuch: 'Units × price is more than 1 billion euros.',

	// Pages
	empty: 'No trades yet',
	emptyHint:
		'Enter your first purchase: choose a security, then enter units and price or the total amount.',
	notFound: 'Trade not found',
	targetNeeded: 'Please choose where it goes.',
	toOther: 'Transfer to another wallet/portfolio',
	upToDecimals: (count: string | number) => `Up to ${count} decimal places.`,
	changeAmount: (amount: string) => `Change amount to ${amount}`,
	changePrice: (price: string) => `Change price to ${price}`,
	givesPrice: (price: string) => `Gives a price of ${price}`,
	one: 'Trade',
	new: 'New trade',
	delete: 'Delete trade',
	wallet: 'Wallet',
	to: 'To',
	chooseTarget: 'Choose wallet or portfolio',
	coin: 'Coin',
	noSecurity: 'None (general)',
	transferHint:
		'Part of a transfer between two wallets/portfolios. It cannot be changed: delete it (both sides disappear) and create it again.',
	moveHint: 'The quantity moves without gain or loss: the purchase cost moves with it.',
	networkFeeHint: 'The network fee in coins. What you paid for them counts as a fee.',
	feeInCoins: 'Fee in coins',
	quantityPriceAmount: 'Quantity, price and amount',
	unitsPriceAmount: 'Units, price and amount',
	twoFields: 'Two of the three fields are enough. The third is calculated.',
	priceEuro: 'Price in €',
	amountEuro: 'Amount in €',
	beforeTaxes: 'Amount before taxes',
	ratio: 'Ratio new : old',
	ratioHint:
		'4:1 means: one unit becomes four. Purchases and sales on the same day already count in new units.',
	counterHint:
		'Books the money automatically from or to this account, e.g. the purchase price from your current account.',
	counterAccount: 'Counter account',
	deleteAsk: 'Delete trade?',
	whichWrong: 'Which value is wrong?',
	conflict: (
		quantity: string | number,
		price: string | number,
		result: string,
		entered: string | number
	) => `${quantity} × €${price} is ${result}, but €${entered} is entered.`
};
