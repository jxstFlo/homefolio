import type { de } from './de.ts';

export const en: typeof de = {
	fetchOff: 'Fetching prices is switched off in the settings',

	// Fetching prices and fund data
	fundsOff: 'Fund provider data is switched off in the settings',
	moved: (provider: string | number, status: string | number) =>
		`${provider} changed its address (HTTP ${status})`,
	down: (provider: string | number, status: string | number) =>
		`${provider} is having problems right now (HTTP ${status})`,
	refused: (provider: string | number, status: string | number) =>
		`${provider} refused the request (HTTP ${status})`,
	tooLarge: 'The answer is too large',
	noProvider: (count: string | number) => `${count} without a matching provider`,
	pricesSaved: (prices: string | number, securities: string | number) =>
		`${prices} prices saved for ${securities} securities`,
	noForeignCurrencies: 'No foreign currencies, nothing to do',
	ratesSavedDays: (rates: string | number, days: string | number) =>
		`${rates} exchange rates of the last ${days} days saved`,
	ratesSaved: (rates: string | number, day: string | number) =>
		`${rates} exchange rates of ${day} saved`
};
