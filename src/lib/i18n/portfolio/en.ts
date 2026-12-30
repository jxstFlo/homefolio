import type { de } from './de.ts';

export const en: typeof de = {
	// Overview of the portfolio
	createSavingsPlan: 'Create savings plan',
	firstDepot: 'Add a portfolio or wallet first',
	firstDepotHint:
		'A portfolio is an account of the type “Portfolio”, for example at your broker. For Bitcoin and others there is the account type “Crypto wallet”. Then you enter purchases and sales.',
	addDepot: 'Add portfolio',
	addWallet: 'Add crypto wallet',
	firstSecurity: 'Add your first security',
	firstSecurityHint:
		'Enter the name and ISIN, for example of your ETF. Then you enter purchases, sales and dividends.',
	value: 'Portfolio value',
	sincePurchase: 'since purchase',
	worth: 'Value',
	curve: 'Value and invested amount over time',
	positions: 'Positions',
	noPrice: 'no price',
	noPositions: 'No positions yet. Enter your first purchase with the +.',
	income: 'Income',
	inTotal: 'in total',
	realized: 'Realised',
	fromSales: 'from sales',
	cashAccount: 'Cash account',
	more: 'More about the portfolio',
	analysisHint: 'Return and split',
	rebalancingHint: 'The split you want',
	saleHint: 'What is left after tax?',

	// Analysis
	byKind: 'By kind',
	byDepot: 'By portfolio',
	nothingYet: 'Nothing to analyse yet',
	nothingYetHint:
		'As soon as you have entered purchases, you see here how your portfolio develops.',
	performance: 'Performance',
	performanceHint:
		'Time-weighted: how well the securities did, no matter when you bought. Internal rate: the interest your money earned, with your purchase dates, from one year on. Deposits are no gain, portfolio fees count as costs.',
	returnTimeWeighted: 'Return (time-weighted)',
	internalRate: 'Internal rate of return p.a.',
	gainInPeriod: 'Gain/loss in the period',
	valueToday: 'Value today',
	perSecurity: 'By security',
	return: 'Return',
	irr: 'IRR',
	dividends12: 'Dividends of the last 12 months',
	noDividends12: 'There were no dividends in the last 12 months.',
	incomePerYear: 'Income per year',
	noIncome: 'No dividends or sales yet.',
	realizedSmall: 'realised',
	split: 'Split',
	insightsHint: 'Regions, countries and sectors, also inside your ETFs'
};
