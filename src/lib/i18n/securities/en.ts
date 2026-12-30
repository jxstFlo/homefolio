import type { de } from './de.ts';

export const en: typeof de = {
	examples: {
		regions: 'North America 70, Europe 20, Pacific 10',
		countries: 'USA 70, Japan 6, Other 24',
		sectors: 'IT 25, Financials 15, Other 60',
		currencies: 'USD 70, EUR 15, Other 15',
		assetClasses: 'Shares 100'
	},
	automatic: 'Automatic',
	automaticAs: (name) => `Automatic (${name})`,
	indexChosen: (index) => `Index: ${index} (chosen by you)`,
	indexFound: (index) => `Index: ${index} (recognised by the name or ISIN)`,
	globalBonds: 'Global Aggregate (bonds)',

	// Form
	decimals0: '0 (whole units only)',
	decimals6: '6 (shares, ETFs)',
	decimals8: '8 (Bitcoin)',
	decimals18: '18 (Ethereum etc.)',
	decimalsAuto: 'Automatic (shares 6, crypto 8)',
	taxClassHint:
		'This decides how much stays tax-free. You find the kind of your fund in its prospectus or at your bank under “Teilfreistellung” (tax-free part of fund income).',
	taxClass: 'Tax type',
	taxFree: (percent: string | number) => `${percent}% tax-free`,
	decimalsHint:
		'How precisely you can enter the quantity. Bitcoin has 8 decimal places, Ethereum and others up to 18.',
	decimals: 'Decimal places',
	tickerHint: 'Ticker: for fetching prices. If it stays empty, the app looks it up by the ISIN.',
	priceCurrency: 'Currency of the prices',
	fetchDaily: 'Fetch prices automatically every day',

	// Pages
	empty: 'No securities yet',
	emptyHint: 'First add what you own or want to buy. Name and ISIN are enough.',
	isinLength: 'An ISIN has 12 characters, e.g. IE00B4L5Y983.',
	currencyCode: 'Currency with three letters, e.g. EUR.',
	decimalsRange: '0 to 18 decimal places.',
	pricePositive: 'The price must be greater than 0.',
	fetchOff: 'Fetching prices is switched off in the settings.',
	nothingDelivered: 'The source did not deliver any prices.',
	fetchFailed: (reason: string | number) =>
		`Fetching did not work: ${reason}. You can enter the price by hand.`,
	unknownIndex: 'Unknown index.',
	fundFailed: (reason: string | number) => `That did not work: ${reason}. The last data is kept.`,
	noProvider: (details: string | number) =>
		`There is no matching provider for this ETF (${details}).`,
	priceDeleted: 'Price deleted',
	fetchNow: 'Fetch prices now',
	calculateSale: 'Calculate a sale',
	editDetails: 'Edit details',
	editSplit: 'Edit split',
	delete: 'Delete security',
	valueAndPrice: 'Value and price',
	atCost: 'at purchase cost, no price yet',
	priceCurve: (name: string | number) => `Price of ${name} over time with purchases and sales`,
	noPriceHint:
		'No price yet. Enter one or fetch the prices. Without a price the app uses what you paid.',
	position: 'Position',
	unitsAfter: ' units',
	prices: 'Prices',
	swipeHint: 'Swipe left to delete.',
	fetching: 'Fetching …',
	byHand: 'by hand',
	composition: 'Composition',
	noDataYet: 'There is no data for this yet.',
	noDataHint: 'Enter it under “Edit split”.',
	oldData: 'This data is older than three months.',
	noIndex: 'No index assigned. Choose it under “Edit split”.',
	dataFrom: (provider: string | number) => `Data from ${provider}`,
	asOf: (day: string) => `As of ${day}`,
	notLoaded: 'Not loaded yet',
	lastFailed: 'Last attempt failed',
	loading: 'Loading …',
	loadNow: 'Load composition now',
	largest: 'Largest positions in the ETF',
	priceIn: (currency: string | number) => `Price in ${currency}`,
	savePrice: 'Save price',
	details: 'Details',
	split: 'Split',
	splitHint:
		'Without your own entries the app uses the data of the fund provider (if switched on) or the built-in data of this index.',
	index: 'Index',
	noneOwn: 'None (own entries)',
	ownEntries: 'Own entries',
	ownHint:
		'Optional, e.g. from the factsheet of your ETF. Name and percent, separated by commas, 100% in total. Your own entries always come first.',
	saveSplit: 'Save split',
	deleteAsk: 'Delete security?',
	deleteHint: 'This only works if there are no trades for it.',
	new: 'New security'
};
