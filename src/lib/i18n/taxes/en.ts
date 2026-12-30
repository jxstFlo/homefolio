import type { de } from './de.ts';

// The official German terms stay, because the bank and the tax office use them. Each page explains
// its own term in a few words; the same term is explained with the same words everywhere.
export const en: typeof de = {
	classes: {
		equity_fund: 'Equity fund',
		mixed_fund: 'Mixed fund',
		real_estate_fund: 'Real estate fund',
		foreign_real_estate_fund: 'Foreign real estate fund',
		other_fund: 'Other fund',
		share: 'Share',
		standard: 'Bond, certificate',
		private_sale: 'Crypto, gold with delivery'
	},
	baseRate: (year) => `Basiszins ${year}`,
	percent: (rate) => `${rate}%`,
	pageMissing: 'Page not found',
	chooseYear: 'Choose year',
	year: (year) => `Year ${year}`,
	taxEstimated: 'Tax, estimated',

	depot: {
		none: 'No Vorabpauschale',
		covered: 'Covered by your tax-free allowance',
		keepReady: 'Keep this amount ready in the cash account',
		short: (account, amount) => `“${account}” is ${amount} short for this`,
		enough: (account) => `“${account}” has enough money`
	},

	overview: {
		empty: 'Nothing to tax yet',
		emptyText: 'As soon as you enter interest or add a portfolio, the app estimates your tax here.',
		advanceDue: (year, date) => `Tax on the Vorabpauschale ${year}, due on ${date}`,
		advancePerDepot: 'Vorabpauschale per portfolio',
		advanceFooter:
			'The Vorabpauschale is an assumed yearly fund income, taxed in advance. This is how much money should be in the cash account on that day. Everything is an estimate, the statement of your bank counts.',
		missingPrices: (count) =>
			count === 1 ? 'A price is missing for one fund' : `Prices are missing for ${count} funds`,
		missingPricesHint: 'The amount above is therefore too low.',
		allowances: 'Freistellungsaufträge',
		allowancesTooMuch: (sum, limit) =>
			`A Freistellungsauftrag tells your bank how much income to leave untaxed. ${sum} in total. A single person may use at most ${limit}, only married couples twice as much.`,
		allowancesSum: (sum, limit) =>
			`A Freistellungsauftrag tells your bank how much income to leave untaxed. ${sum} of at most ${limit} in total. Tap a bank to enter the amount.`,
		left: 'left',
		allowanceOf: (bank) => `Freistellungsauftrag at ${bank}`,
		used: (used, allowance) => `${used} of ${allowance} used`,
		noAllowance: 'No Freistellungsauftrag entered',
		assignBank: 'Assign the accounts to a bank so that the tax-free allowance counts.',
		income: (year) => `Income ${year}`,
		dividends: 'Dividends and distributions',
		sales: 'Sales',
		incomeFromCategory: (category) =>
			`This counts transactions in the category “${category}” and the trades in your portfolio, each before tax. The app does not credit foreign taxes on dividends.`,
		incomeFromApp:
			'This counts the interest the app books and the trades in your portfolio, each before tax. The app does not credit foreign taxes on dividends.',
		afterTax: (amount) => `${amount} after tax`,
		advanceOf: (year) => `Vorabpauschale ${year}`,
		advanceHint: 'taxable part, no money received',
		outside: 'Outside the app',
		noIncome: 'No income yet',
		losses: 'Losses for later',
		lossesHint: 'reduce the tax on future gains',
		privateSales: 'Crypto and gold sold',
		privateSalesFooter:
			'Gains from selling within a year of buying belong in your tax return. If all such gains together stay below €1,000 a year, they are tax-free. The bank does not deduct anything here.',
		heldLonger: 'Held for more than a year',
		taxFree: 'tax-free',
		soldWithinYear: 'Sold within a year',
		check: 'Please check',
		checkFooter:
			'The app only guessed the tax type. You can change it on the page of the security under “⋯” and “Edit details”.',
		calculatedAs: (taxClass) => `calculated as: ${taxClass}`,
		more: 'More about taxes',
		noChurchTax: 'none',
		calculatorHint: 'What is left after tax?'
	},

	basics: {
		none: 'None',
		hint: 'If you pay church tax (Kirchensteuer): 8% in Bavaria and Baden-Württemberg, 9% in all other federal states.',
		baseRateHint:
			'The Basiszins is the yearly base rate for the Vorabpauschale. The Federal Ministry of Finance publishes it in January. Until you enter it or the app brings it along, the app uses the rate of the year before.',
		notKnown: 'not known yet',
		baseRateError: 'Please enter an interest rate, e.g. 3.2.'
	},

	allowance: {
		title: 'Freistellungsauftrag',
		hint: (year, limit) =>
			`A Freistellungsauftrag tells your bank how much income to leave untaxed. It applies from ${year} until you enter something else for a later year. A single person can spread at most ${limit} across all banks.`,
		otherIncome: (year) => `Other income ${year}`,
		otherIncomeHint: (year) =>
			`Only needed if this bank paid you interest or dividends in ${year} that are not in the app. Enter the taxable amount.`,
		tooMuch: (limit) => `At most ${limit} (married couples).`
	},

	advance: {
		title: 'Vorabpauschale',
		empty: 'No funds in your portfolio',
		emptyText:
			'The Vorabpauschale is an assumed yearly fund income, taxed in advance. It only applies to funds and ETFs that you hold on 31 December.',
		due: (date) => `Estimated tax, due from ${date}`,
		collected: (date) => `Estimated tax, collected from ${date}`,
		running:
			'The year is not over yet. What counts is what you hold on 31 December and the price on that day.',
		position: (name, amount) => `${name}, Vorabpauschale ${amount}`,
		unknown: 'unknown',
		partTaxFree: (taxClass, percent) => `${taxClass}, ${percent}% tax-free`,
		startMissing: (year) =>
			`The price from the start of ${year} is missing. Enter it on the page of the security.`,
		endMissing: (year) =>
			`The price from the end of ${year} is missing. Enter it on the page of the security.`,
		prices: (quantity, start, end) => `${quantity} units, price from ${start} to ${end}`,
		taxable: 'Taxable part',
		fromAllowance: (year) => `From the tax-free allowance ${year}`,
		allowanceIs: (amount) => `Freistellungsauftrag ${amount}`,
		noAllowance: 'no Freistellungsauftrag entered',
		howTitle: 'How it is calculated',
		how: 'The Vorabpauschale is an assumed yearly fund income, taxed in advance. Vorabpauschale = price at the start of the year × Basiszins × 70%, but at most the gain of the year. Distributions are deducted, and purchases only count from the month you bought. What you pay tax on here is not taxed again when you sell. Everything is an estimate, the statement of your bank counts.',
		ratePublished: 'yearly base rate, published by the Federal Ministry of Finance',
		rateOwn: 'yearly base rate, entered by you',
		rateEstimated: (year) => `yearly base rate, not published yet, using the rate of ${year}`,
		taxRate: 'Tax rate',
		withSoli: 'including the solidarity surcharge',
		withSoliAndChurch: (rate) => `including the solidarity surcharge and ${rate}% church tax`
	}
};
