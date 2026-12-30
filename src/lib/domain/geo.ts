/**
 * Names used by the look-through: countries (German, with region and currency), sectors and
 * asset classes. Fund providers write them in many ways ("United States", "Vereinigte Staaten",
 * "US") – `canonicalCountry` & Co. turn those into one name.
 */

import { t } from '#lib/i18n/geo/index.ts';

export const REGIONS = {
	northAmerica: 'Nordamerika',
	europe: 'Europa',
	pacific: 'Pazifik',
	emerging: 'Schwellenländer',
	other: 'Sonstige'
} as const;

/** Bucket for a fund without data in this dimension. */
export const NO_DATA = 'Ohne Daten';
/** Bucket for holdings where the dimension does not apply (coins, gold, a house …). */
export const NOT_APPLICABLE = 'Krypto & Sachwerte';
/** Rest of a factsheet that lists only the largest countries. */
export const OTHERS = 'Sonstige';

interface CountryInfo {
	name: string;
	region: string;
	currency: string;
	/** Other spellings: English, German variants, ISO code. */
	aliases: string[];
}

const C = (
	name: string,
	region: keyof typeof REGIONS,
	currency: string,
	...aliases: string[]
): CountryInfo => ({ name, region: REGIONS[region], currency, aliases });

/** Countries of the common indices (MSCI classification of developed and emerging markets). */
export const COUNTRIES: CountryInfo[] = [
	C(
		'USA',
		'northAmerica',
		'USD',
		'United States',
		'Vereinigte Staaten',
		'Vereinigte Staaten von Amerika',
		'US',
		'U.S.',
		'USA'
	),
	C('Kanada', 'northAmerica', 'CAD', 'Canada', 'CA'),
	C('Japan', 'pacific', 'JPY', 'JP'),
	C('Australien', 'pacific', 'AUD', 'Australia', 'AU'),
	C('Hongkong', 'pacific', 'HKD', 'Hong Kong', 'HK'),
	C('Singapur', 'pacific', 'SGD', 'Singapore', 'SG'),
	C('Neuseeland', 'pacific', 'NZD', 'New Zealand', 'NZ'),
	C(
		'Vereinigtes Königreich',
		'europe',
		'GBP',
		'United Kingdom',
		'Großbritannien',
		'Großbritannien (UK)',
		'UK',
		'GB'
	),
	C('Deutschland', 'europe', 'EUR', 'Germany', 'DE'),
	C('Frankreich', 'europe', 'EUR', 'France', 'FR'),
	C('Schweiz', 'europe', 'CHF', 'Switzerland', 'CH'),
	C('Niederlande', 'europe', 'EUR', 'Netherlands', 'NL'),
	C('Schweden', 'europe', 'SEK', 'Sweden', 'SE'),
	C('Spanien', 'europe', 'EUR', 'Spain', 'ES'),
	C('Italien', 'europe', 'EUR', 'Italy', 'IT'),
	C('Dänemark', 'europe', 'DKK', 'Denmark', 'DK'),
	C('Finnland', 'europe', 'EUR', 'Finland', 'FI'),
	C('Belgien', 'europe', 'EUR', 'Belgium', 'BE'),
	C('Norwegen', 'europe', 'NOK', 'Norway', 'NO'),
	C('Irland', 'europe', 'EUR', 'Ireland', 'IE'),
	C('Österreich', 'europe', 'EUR', 'Austria', 'AT'),
	C('Portugal', 'europe', 'EUR', 'PT'),
	C('Luxemburg', 'europe', 'EUR', 'Luxembourg', 'LU'),
	C('Israel', 'europe', 'ILS', 'IL'),
	C('Slowakei', 'europe', 'EUR', 'Slovakia', 'Slowakei -slowakische Republik-', 'SK'),
	C('Slowenien', 'europe', 'EUR', 'Slovenia', 'SI'),
	C('Kroatien', 'europe', 'EUR', 'Croatia', 'HR'),
	C('Bulgarien', 'europe', 'EUR', 'Bulgaria', 'BG'),
	C('Litauen', 'europe', 'EUR', 'Lithuania', 'LT'),
	C('Lettland', 'europe', 'EUR', 'Latvia', 'LV'),
	C('Estland', 'europe', 'EUR', 'Estonia', 'EE'),
	C('Zypern', 'europe', 'EUR', 'Cyprus', 'CY'),
	C('Rumänien', 'europe', 'RON', 'Romania', 'RO'),
	C('China', 'emerging', 'CNY', 'CN'),
	C('Taiwan', 'emerging', 'TWD', 'TW'),
	C('Indien', 'emerging', 'INR', 'India', 'IN'),
	C(
		'Südkorea',
		'emerging',
		'KRW',
		'Korea',
		'Korea (South)',
		'Süd Korea',
		'South Korea',
		'Korea, Republik',
		'KR'
	),
	C('Brasilien', 'emerging', 'BRL', 'Brazil', 'BR'),
	C('Saudi-Arabien', 'emerging', 'SAR', 'Saudi Arabia', 'SA'),
	C('Südafrika', 'emerging', 'ZAR', 'South Africa', 'ZA'),
	C('Mexiko', 'emerging', 'MXN', 'Mexico', 'MX'),
	C(
		'Vereinigte Arabische Emirate',
		'emerging',
		'AED',
		'United Arab Emirates',
		'Ver. Arabische Emirate',
		'AE'
	),
	C('Indonesien', 'emerging', 'IDR', 'Indonesia', 'ID'),
	C('Malaysia', 'emerging', 'MYR', 'MY'),
	C('Thailand', 'emerging', 'THB', 'TH'),
	C('Polen', 'emerging', 'PLN', 'Poland', 'PL'),
	C('Katar', 'emerging', 'QAR', 'Qatar', 'QA'),
	C('Kuwait', 'emerging', 'KWD', 'KW'),
	C('Türkei', 'emerging', 'TRY', 'Turkey', 'Türkiye', 'TR'),
	C('Philippinen', 'emerging', 'PHP', 'Philippines', 'PH'),
	C('Griechenland', 'emerging', 'EUR', 'Greece', 'GR'),
	C('Chile', 'emerging', 'CLP', 'CL'),
	C('Peru', 'emerging', 'PEN', 'PE'),
	C('Kolumbien', 'emerging', 'COP', 'Colombia', 'CO'),
	C('Ungarn', 'emerging', 'HUF', 'Hungary', 'HU'),
	C('Tschechien', 'emerging', 'CZK', 'Czech Republic', 'Tschechische Republik', 'CZ'),
	C('Ägypten', 'emerging', 'EGP', 'Egypt', 'EG')
];

export const SECTORS = {
	it: 'Informationstechnologie',
	financials: 'Finanzen',
	health: 'Gesundheit',
	industrials: 'Industrie',
	discretionary: 'Zyklischer Konsum',
	communication: 'Kommunikation',
	staples: 'Basiskonsumgüter',
	energy: 'Energie',
	materials: 'Rohstoffe & Materialien',
	utilities: 'Versorger',
	realEstate: 'Immobilien',
	government: 'Staatsanleihen',
	corporate: 'Unternehmensanleihen',
	securitized: 'Verbriefte Anleihen',
	agency: 'Behörden & Supranationale',
	cash: 'Liquidität'
} as const;

const SECTOR_ALIASES: Record<string, string[]> = {
	[SECTORS.it]: ['Information Technology', 'IT', 'Technology', 'Technologie'],
	[SECTORS.financials]: [
		'Financials',
		'Finance',
		'Financial',
		'Finanzwesen',
		'Finanzdienstleistungen'
	],
	[SECTORS.health]: ['Health Care', 'Healthcare', 'Gesundheitswesen', 'Gesundheitsversorgung'],
	[SECTORS.industrials]: ['Industrials', 'Industrial', 'Industrieunternehmen'],
	[SECTORS.discretionary]: [
		'Consumer Discretionary',
		'Zyklische Konsumgüter',
		'Nicht-Basiskonsumgüter',
		'Konsumgüter (zyklisch)'
	],
	[SECTORS.communication]: [
		'Communication',
		'Communication Services',
		'Telecommunication Services',
		'Kommunikationsdienste',
		'Kommunikationsdienstleistungen',
		'Telekommunikation'
	],
	[SECTORS.staples]: [
		'Consumer Staples',
		'Nichtzyklische Konsumgüter',
		'Nicht-zyklische Konsumgüter',
		'Basiskonsum'
	],
	[SECTORS.energy]: ['Energy'],
	[SECTORS.materials]: [
		'Materials',
		'Material',
		'Materialien',
		'Roh-, Hilfs- & Betriebsstoffe',
		'Grundstoffe'
	],
	[SECTORS.utilities]: ['Utilities', 'Versorgungsbetriebe', 'Versorgungsunternehmen'],
	[SECTORS.realEstate]: ['Real Estate', 'Immobilienwirtschaft'],
	[SECTORS.government]: [
		'Government',
		'Treasuries',
		'Treasury',
		'Sovereign',
		'Staat',
		'Schatzbriefe'
	],
	[SECTORS.corporate]: [
		'Corporate',
		'Corporates',
		'Unternehmen',
		'Bankwesen',
		'Versicherung',
		'Finanzunternehmen',
		'Sonstige Finanzwerte',
		'Makler/Vermögensverwalter/Börsen',
		'REITS',
		'Elektroindustrie',
		'Erdgas',
		'Sonstige Versorger',
		'Grundstoffindustrie',
		'Produktionsmittel',
		'Transport',
		'Sonstige Industrie'
	],
	[SECTORS.securitized]: [
		'Securitized',
		'Mortgage Backed',
		'MBS',
		'Agency-Anleihen (festverzinslich)',
		'Hypothekarisch besichert',
		'Hybrid besichert',
		'Öffentlicher Sektor besichert',
		'Cmbs',
		'Whole-Business-Verbriefungen',
		'Versorger mit gestrandeten Kosten (Stranded Costs)'
	],
	[SECTORS.agency]: [
		'Agency',
		'Supranational',
		'Government Related',
		'Quasi-Staat',
		'Gehalten, keine Gewährleistung',
		'Supranationaler',
		'Kommunalverwaltung',
		'Garantie der Kommunalverwaltung',
		'Keine Garantie durch die Kommunalverwaltung',
		'Staatlich garantiert',
		'Staatlich gefördert',
		'Staatliche Emittenten'
	],
	[SECTORS.cash]: [
		'Cash and/or Derivatives',
		'Cash',
		'Cash und/oder Derivate',
		'Barmittel',
		'Barmittel und/oder Derivate',
		'Barmittel & Derivate',
		'Money Market'
	]
};

export const ASSET_CLASSES = {
	equity: 'Aktien',
	bonds: 'Anleihen',
	cash: 'Liquidität',
	crypto: 'Krypto',
	metals: 'Edelmetalle',
	commodities: 'Rohstoffe',
	realAssets: 'Sachwerte',
	other: 'Sonstiges'
} as const;

const ASSET_CLASS_ALIASES: Record<string, string[]> = {
	[ASSET_CLASSES.equity]: [
		'Equity',
		'Equities',
		'Aktie',
		'Stock',
		'Stocks',
		'Depository Receipts',
		'Preferred Stock',
		'Share Class',
		'Right',
		'Warrants'
	],
	[ASSET_CLASSES.bonds]: ['Fixed Income', 'Bond', 'Bonds', 'Anleihe', 'Renten', 'Festverzinslich'],
	[ASSET_CLASSES.cash]: [
		'Cash',
		'Money Market',
		'Geldmarkt',
		'Barmittel',
		'Cash Collateral and Margins',
		'FX',
		'Future',
		'Futures',
		'Derivate'
	]
};

const fold = (text: string) =>
	text
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();

function lookup(entries: [string, string[]][]): Map<string, string> {
	const map = new Map<string, string>();
	for (const [name, aliases] of entries) {
		for (const alias of [name, ...aliases]) map.set(fold(alias), name);
	}
	return map;
}

const countryLookup = lookup(COUNTRIES.map((c) => [c.name, c.aliases]));
const countryInfo = new Map(COUNTRIES.map((c) => [c.name, c]));
const sectorLookup = lookup(Object.entries(SECTOR_ALIASES));
const assetClassLookup = lookup(
	Object.values(ASSET_CLASSES).map((name) => [name, ASSET_CLASS_ALIASES[name] ?? []])
);

/** "United States", "Vereinigte Staaten", "US" → "USA"; unknown names stay as written. */
export function canonicalCountry(text: string): string {
	return countryLookup.get(fold(text)) ?? text.trim();
}

export function canonicalSector(text: string): string {
	return sectorLookup.get(fold(text)) ?? text.trim();
}

export function canonicalAssetClass(text: string): string {
	return assetClassLookup.get(fold(text)) ?? text.trim();
}

/** ISO currency code, e.g. "usd" → "USD". */
export function canonicalCurrency(text: string): string {
	return text.trim().toUpperCase();
}

/** Region of a country (by its canonical name); unknown countries → "Sonstige". */
export function regionOf(country: string): string {
	return countryInfo.get(country)?.region ?? REGIONS.other;
}

/** Currency of a country's market; unknown → null. */
export function currencyOf(country: string): string | null {
	return countryInfo.get(country)?.currency ?? null;
}

/**
 * The names above are stored and compared in German. This is what a page shows: the name in the
 * language of the app. Names the app does not know (typed by the user) stay as they are.
 */
export function geoName(key: string): string {
	const names: Record<string, string> = t.names;
	return Object.hasOwn(names, key) ? names[key] : key;
}

/** The way back from a typed or shown name to the stored one: "Europe" → "Europa". */
export function geoKey(shown: string): string {
	const wanted = fold(shown);
	return Object.entries(t.names).find(([, name]) => fold(name) === wanted)?.[0] ?? shown;
}
