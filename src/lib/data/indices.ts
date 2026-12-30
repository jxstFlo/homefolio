/**
 * Bundled base data for the ETF look-through: the rough composition of common indices, so the
 * look-through works without internet. Maintained by hand.
 *
 * Weights in basis points (1 % = 100), rounded; what is missing to 100 % counts as "Sonstige".
 * Regions and currencies follow from the countries unless given. Values are rounded
 * approximations of the public index factsheets as of `INDEX_DATA_AS_OF` – good enough to see
 * where the money roughly is, not to the decimal.
 */
import { ASSET_CLASSES as A, SECTORS as S } from '#lib/domain/geo.ts';
import { t } from '#lib/i18n/securities/index.ts';

export const INDEX_DATA_AS_OF = '2025-06-30';

type Table = Record<string, number>;

export interface IndexData {
	key: string;
	name: string;
	/** ETFs known to track it (ISIN). */
	isins: string[];
	/** Recognises an ETF by its name, tried in the order of `INDICES`. */
	pattern: RegExp;
	countries: Table;
	sectors: Table;
	assetClasses: Table;
	/** Only where it does not follow from the countries (bonds). */
	currencies?: Table;
}

const equity = { [A.equity]: 10_000 };
const bonds = { [A.bonds]: 10_000 };

const WORLD_SECTORS: Table = {
	[S.it]: 2_680,
	[S.financials]: 1_680,
	[S.industrials]: 1_100,
	[S.discretionary]: 1_000,
	[S.health]: 980,
	[S.communication]: 830,
	[S.staples]: 590,
	[S.energy]: 360,
	[S.materials]: 310,
	[S.utilities]: 270,
	[S.realEstate]: 200
};

const ACWI_SECTORS: Table = {
	[S.it]: 2_640,
	[S.financials]: 1_750,
	[S.industrials]: 1_050,
	[S.discretionary]: 1_050,
	[S.health]: 900,
	[S.communication]: 850,
	[S.staples]: 580,
	[S.energy]: 380,
	[S.materials]: 340,
	[S.utilities]: 260,
	[S.realEstate]: 200
};

const EUROPE_SECTORS: Table = {
	[S.financials]: 2_450,
	[S.industrials]: 1_800,
	[S.health]: 1_350,
	[S.staples]: 900,
	[S.discretionary]: 800,
	[S.it]: 700,
	[S.materials]: 550,
	[S.energy]: 450,
	[S.communication]: 450,
	[S.utilities]: 450,
	[S.realEstate]: 100
};

export const INDICES: IndexData[] = [
	{
		key: 'msci-acwi-imi',
		name: 'MSCI ACWI IMI',
		isins: ['IE00B3YLTY66'],
		pattern: /acwi\s*imi|all\s*country\s*world\s*imi/i,
		countries: {
			USA: 6_200,
			Japan: 520,
			'Vereinigtes Königreich': 340,
			China: 290,
			Kanada: 290,
			Frankreich: 230,
			Taiwan: 200,
			Deutschland: 210,
			Indien: 210,
			Schweiz: 210,
			Australien: 180,
			Südkorea: 110,
			Niederlande: 100,
			Schweden: 90,
			Italien: 70,
			Spanien: 70,
			Dänemark: 50,
			Brasilien: 50
		},
		sectors: { ...ACWI_SECTORS, [S.it]: 2_480, [S.industrials]: 1_150, [S.realEstate]: 260 },
		assetClasses: equity
	},
	{
		key: 'msci-acwi',
		name: 'MSCI ACWI',
		isins: ['IE00B6R52259', 'IE00BYM11H29'],
		pattern: /\bacwi\b|all\s*country\s*world/i,
		countries: {
			USA: 6_400,
			Japan: 480,
			'Vereinigtes Königreich': 320,
			China: 280,
			Kanada: 280,
			Frankreich: 240,
			Deutschland: 220,
			Schweiz: 210,
			Taiwan: 190,
			Indien: 180,
			Australien: 160,
			Südkorea: 100,
			Niederlande: 100,
			Schweden: 80,
			Spanien: 70,
			Italien: 70,
			Dänemark: 50,
			Brasilien: 50,
			Hongkong: 50,
			'Saudi-Arabien': 40
		},
		sectors: ACWI_SECTORS,
		assetClasses: equity
	},
	{
		key: 'ftse-all-world',
		name: 'FTSE All-World',
		isins: ['IE00BK5BQT80', 'IE00B3RBWM25'],
		pattern: /all[\s-]*world/i,
		countries: {
			USA: 6_250,
			Japan: 580,
			'Vereinigtes Königreich': 360,
			China: 280,
			Kanada: 270,
			Frankreich: 230,
			Deutschland: 210,
			Schweiz: 210,
			Taiwan: 200,
			Indien: 200,
			Australien: 180,
			Südkorea: 110,
			Niederlande: 100,
			Schweden: 80,
			Spanien: 70,
			Italien: 70
		},
		sectors: ACWI_SECTORS,
		assetClasses: equity
	},
	{
		key: 'msci-em',
		name: 'MSCI Emerging Markets',
		isins: ['IE00BKM4GZ66', 'IE00BTJRMP35', 'LU1681045370'],
		pattern: /emerging\s*markets|\bmsci\s*em\b|schwellenl/i,
		countries: {
			China: 2_700,
			Taiwan: 1_850,
			Indien: 1_850,
			Südkorea: 950,
			Brasilien: 450,
			'Saudi-Arabien': 380,
			Südafrika: 320,
			Mexiko: 200,
			Malaysia: 140,
			'Vereinigte Arabische Emirate': 140,
			Indonesien: 130,
			Thailand: 120,
			Polen: 90,
			Katar: 80,
			Kuwait: 80,
			Türkei: 60,
			Philippinen: 50,
			Griechenland: 50,
			Chile: 50
		},
		sectors: {
			[S.it]: 2_400,
			[S.financials]: 2_400,
			[S.discretionary]: 1_300,
			[S.communication]: 1_000,
			[S.industrials]: 700,
			[S.materials]: 600,
			[S.staples]: 450,
			[S.energy]: 430,
			[S.health]: 350,
			[S.utilities]: 240,
			[S.realEstate]: 130
		},
		assetClasses: equity
	},
	{
		key: 'ftse-developed',
		name: 'FTSE Developed',
		isins: ['IE00BK5BQV03'],
		pattern: /developed\s*world|ftse\s*developed/i,
		countries: {
			USA: 6_850,
			Japan: 620,
			'Vereinigtes Königreich': 390,
			Kanada: 290,
			Frankreich: 260,
			Schweiz: 240,
			Deutschland: 240,
			Australien: 190,
			Südkorea: 120,
			Niederlande: 110,
			Schweden: 90,
			Spanien: 80,
			Italien: 80,
			Dänemark: 60,
			Hongkong: 50
		},
		sectors: WORLD_SECTORS,
		assetClasses: equity
	},
	{
		key: 'msci-world',
		name: 'MSCI World',
		isins: ['IE00B4L5Y983', 'IE00BJ0KDQ92', 'LU1681043599', 'IE00BFY0GT14', 'IE00B0M62Q58'],
		pattern: /msci\s*world|core\s*world/i,
		countries: {
			USA: 7_190,
			Japan: 550,
			'Vereinigtes Königreich': 360,
			Kanada: 320,
			Frankreich: 270,
			Deutschland: 250,
			Schweiz: 240,
			Australien: 180,
			Niederlande: 120,
			Schweden: 90,
			Spanien: 80,
			Italien: 80,
			Dänemark: 60,
			Hongkong: 50,
			Singapur: 40,
			Finnland: 30,
			Belgien: 30,
			Israel: 20,
			Norwegen: 20,
			Irland: 20
		},
		sectors: WORLD_SECTORS,
		assetClasses: equity
	},
	{
		key: 'sp500',
		name: 'S&P 500',
		isins: ['IE00B5BMR087', 'IE00B3XXRP09', 'IE00BFMXXD54', 'LU0496786574'],
		pattern: /s\s*&\s*p\s*500|\bsp\s*500\b/i,
		countries: { USA: 10_000 },
		sectors: {
			[S.it]: 3_370,
			[S.financials]: 1_350,
			[S.discretionary]: 1_050,
			[S.health]: 950,
			[S.communication]: 950,
			[S.industrials]: 850,
			[S.staples]: 550,
			[S.energy]: 300,
			[S.utilities]: 240,
			[S.realEstate]: 200,
			[S.materials]: 190
		},
		assetClasses: equity
	},
	{
		key: 'nasdaq100',
		name: 'Nasdaq-100',
		isins: ['IE00B53SZB19', 'LU1681038243'],
		pattern: /nasdaq[\s-]*100/i,
		countries: {
			USA: 9_700,
			Niederlande: 100,
			'Vereinigtes Königreich': 100,
			China: 50,
			Kanada: 50
		},
		sectors: {
			[S.it]: 5_180,
			[S.communication]: 1_600,
			[S.discretionary]: 1_300,
			[S.health]: 600,
			[S.staples]: 500,
			[S.industrials]: 450,
			[S.utilities]: 140,
			[S.materials]: 120,
			[S.energy]: 50,
			[S.financials]: 40,
			[S.realEstate]: 20
		},
		assetClasses: equity
	},
	{
		key: 'stoxx-europe-600',
		name: 'STOXX Europe 600',
		isins: ['DE0002635307', 'LU0908500753'],
		pattern: /stoxx\s*(europe\s*)?600/i,
		countries: {
			'Vereinigtes Königreich': 2_400,
			Frankreich: 1_550,
			Deutschland: 1_450,
			Schweiz: 1_400,
			Niederlande: 700,
			Schweden: 550,
			Spanien: 480,
			Italien: 450,
			Dänemark: 380,
			Finnland: 160,
			Belgien: 150,
			Norwegen: 100,
			Irland: 80,
			Österreich: 40,
			Portugal: 40,
			Polen: 40,
			Luxemburg: 30
		},
		sectors: EUROPE_SECTORS,
		assetClasses: equity
	},
	{
		key: 'msci-europe',
		name: 'MSCI Europe',
		isins: ['IE00B4K48X80', 'IE00B1YZSC51', 'LU1681042609'],
		pattern: /msci\s*europe|core\s*europe/i,
		countries: {
			'Vereinigtes Königreich': 2_250,
			Frankreich: 1_650,
			Schweiz: 1_450,
			Deutschland: 1_500,
			Niederlande: 700,
			Schweden: 550,
			Spanien: 500,
			Italien: 450,
			Dänemark: 400,
			Finnland: 150,
			Belgien: 150,
			Norwegen: 100,
			Irland: 50,
			Österreich: 30,
			Portugal: 30
		},
		sectors: EUROPE_SECTORS,
		assetClasses: equity
	},
	{
		key: 'euro-stoxx-50',
		name: 'EURO STOXX 50',
		isins: ['DE0005933956', 'LU0380865021'],
		pattern: /euro\s*stoxx\s*50/i,
		countries: {
			Frankreich: 3_500,
			Deutschland: 3_100,
			Niederlande: 1_500,
			Spanien: 900,
			Italien: 700,
			Belgien: 200,
			Finnland: 100
		},
		sectors: {
			[S.financials]: 2_300,
			[S.industrials]: 1_500,
			[S.it]: 1_400,
			[S.discretionary]: 1_400,
			[S.staples]: 700,
			[S.health]: 700,
			[S.materials]: 500,
			[S.communication]: 500,
			[S.energy]: 500,
			[S.utilities]: 500
		},
		assetClasses: equity
	},
	{
		key: 'dax',
		name: 'DAX',
		isins: ['DE0005933931', 'LU0274211480'],
		pattern: /\bdax\b/i,
		countries: { Deutschland: 10_000 },
		sectors: {
			[S.industrials]: 2_500,
			[S.financials]: 2_000,
			[S.it]: 1_300,
			[S.discretionary]: 1_100,
			[S.materials]: 700,
			[S.health]: 700,
			[S.communication]: 700,
			[S.utilities]: 500,
			[S.staples]: 300,
			[S.realEstate]: 150,
			[S.energy]: 50
		},
		assetClasses: equity
	},
	{
		key: 'euro-government-bonds',
		name: 'Euro-Staatsanleihen',
		isins: ['IE00B4WXJJ64', 'LU0290355717', 'LU1681046931'],
		pattern:
			/(euro|eur|€).*(gov|government|staatsanl|sovereign|treasury)|(gov|government|staatsanl).*(euro|eur\b)/i,
		countries: {
			Frankreich: 2_400,
			Italien: 2_200,
			Deutschland: 1_900,
			Spanien: 1_300,
			Belgien: 500,
			Niederlande: 450,
			Österreich: 300,
			Finnland: 150,
			Irland: 150,
			Portugal: 150,
			Slowakei: 50,
			Slowenien: 40
		},
		sectors: { [S.government]: 10_000 },
		assetClasses: bonds,
		currencies: { EUR: 10_000 }
	},
	{
		key: 'global-aggregate',
		get name() {
			return t.globalBonds;
		},
		isins: ['IE00B3F81409', 'IE00BDBRDM35'],
		pattern: /global\s*aggregate|global\s*agg\b/i,
		countries: {
			USA: 4_000,
			Japan: 900,
			China: 900,
			Frankreich: 500,
			Deutschland: 450,
			'Vereinigtes Königreich': 450,
			Italien: 350,
			Kanada: 300,
			Spanien: 250
		},
		sectors: {
			[S.government]: 5_500,
			[S.corporate]: 1_800,
			[S.securitized]: 1_200,
			[S.agency]: 1_500
		},
		assetClasses: bonds,
		currencies: { USD: 4_500, EUR: 2_200, JPY: 900, CNY: 900, GBP: 450, CAD: 300 }
	}
];

const byKey = new Map(INDICES.map((index) => [index.key, index]));

export function indexByKey(key: string | null | undefined): IndexData | undefined {
	return key ? byKey.get(key) : undefined;
}

/** Finds the index of a fund: first by ISIN, then by name. Small caps are not mixed up. */
export function matchIndex(fund: { isin: string | null; name: string }): IndexData | undefined {
	if (fund.isin) {
		const byIsin = INDICES.find((index) => index.isins.includes(fund.isin!));
		if (byIsin) return byIsin;
	}
	if (
		/small\s*cap|mid\s*cap|momentum|value|quality|min(imum)?\s*vol|esg|sri|climate|paris/i.test(
			fund.name
		)
	)
		return undefined;
	return INDICES.find((index) => index.pattern.test(fund.name));
}
