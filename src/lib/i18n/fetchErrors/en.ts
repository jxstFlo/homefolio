import type { de } from './de.ts';

export const en: typeof de = {
	// Prices and exchange rates
	priceFailed: (symbol, status) => `Fetching the price of ${symbol} failed (HTTP ${status})`,
	noPrices: (symbol) => `No prices for ${symbol}`,
	searchFailed: (status) => `The search failed (HTTP ${status})`,
	ratesNoDate: 'ECB rates: no date found',
	ratesEmpty: 'ECB rates: no rates found',
	ratesUnreachable: (status) => `ECB rates not reachable (HTTP ${status})`,
	needsTicker: (name) => `${name}: ticker or ISIN is missing`,
	noTicker: (name) => `${name}: no ticker found for the ISIN`,
	otherCurrency: (name, found, expected) =>
		`${name}: The prices are in ${found}, but the security is set to ${expected}. Please change the currency.`,

	// Files of the fund providers
	fileTooLarge: (provider) => `${provider} sent a file that is far too large`,
	tooSlow: (provider) => `${provider} did not answer in time`,
	unreachable: (provider) => `${provider} is not reachable right now`,
	webPage: (provider) => `${provider} sent a web page instead of the data`,
	noFundNumber: 'iShares does not give a fund number',
	listUnreadable: 'iShares sent a list of funds that cannot be read',
	notInList: (isin) => `iShares does not have ${isin} in its list of funds`,
	noTable: 'No table of holdings was found in the file',
	noDate: 'The file does not contain a date',
	noColumn: (column) => `The column “${column}” is missing in the file`,
	emptyTable: 'The table contains no holdings',
	emptyFile: 'The file contains no holdings',
	incomplete: 'The list of holdings is incomplete',
	excelTooLarge: 'The Excel file is too large',
	excelInvalid: 'Not a valid Excel file (ZIP directory is missing)',
	excelDamaged: 'Damaged Excel file',
	excelNoSheet: 'The Excel file contains no worksheet',
	excelColumns: 'The Excel file has too many columns',

	// Columns of these files
	columns: { country: 'Country', sector: 'Sector', currency: 'Currency' }
};
