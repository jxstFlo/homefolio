import type { de } from './de.ts';

export const en: typeof de = {
	excludedBefore: 'Without crypto and real assets (',
	excludedAfter: {
		region: '): they have no region. You find them under “Class”.',
		country: '): they have no country. You find them under “Class”.',
		sector: '): they have no sector. You find them under “Class”.',
		currency: '): they have no currency. You find them under “Class”.',
		asset_class: '): they have no class. You find them under “Class”.'
	},
	refreshHint:
		'Loads what your ETFs contain from iShares and Xtrackers (only the identifier of the ETF is sent). Automatically once a month.',
	lastRefresh: (day) => `Last time: ${day}.`,
	unassigned: 'Not assigned',
	splitBy: (title: string | number) => `Split by ${title}`,
	regions: 'Regions',
	countries: 'Countries',
	sectors: 'Sectors',
	currencies: 'Currencies',
	assetClasses: 'Asset classes',
	region: 'Region',
	country: 'Country',
	sector: 'Sector',
	class: 'Class',
	fromProvider: 'from the fund provider',
	fromIndex: 'basic data of the index',
	fromCountries: 'derived from the countries',
	fromKind: 'from the kind of security',
	notUnderstood: (part: string | number) =>
		`I do not understand “${part}”. Write for example “USA 60, Europe 40”.`,
	twice: (name: string | number) => `“${name}” appears twice.`,
	notHundred: 'The shares must add up to 100%.',

	// Page
	providerOff: 'Fund provider data is switched off in the settings.',
	more: (count: string | number) => `More (${count})`,
	notLoaded: (reason: string | number) => `Provider data not loaded: ${reason}`,
	noDataHint: 'No data. Choose the index or enter the split.',
	old: (day: string) => `Data older than three months (as of ${day}).`,
	withoutData: (dimensions: string | number) => `No data: ${dimensions}.`,
	empty: 'No insights yet',
	emptyAccount: (name: string | number) =>
		`As soon as there are securities or crypto in “${name}”, you see here how they are spread across regions, countries and sectors.`,
	emptyHint:
		'As soon as you have entered securities, crypto or real assets, you see here how your wealth is spread across regions, countries and sectors.',
	introAccount: (name: string | number) =>
		`Only “${name}”: your ETFs split into what is inside them, together with shares and crypto.`,
	intro: 'Your ETFs split into what is inside them, together with shares, crypto and real assets.',
	splitChoice: 'Split by',
	largest: 'Largest single positions',
	largestHint:
		'Across all ETFs (with provider data) and your shares. Share of all securities and crypto.',
	ofDepot: 'of your portfolio',
	sources: 'Data sources of your ETFs',
	sourcesHint: (day: string) =>
		`Your own entries come first, then provider data, then the built-in index data (as of ${day}).`,
	asOfSuffix: (day: string) => ` · as of ${day}`,
	noData: 'No data',
	updated: 'Updated',
	providerOffHint: 'Provider data is off. Switch it on under Settings → Insights.',
	updateNow: 'Update now',
	toSettings: 'Go to settings'
};
