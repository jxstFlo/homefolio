/**
 * German capital income tax for private investors: rates and yearly values.
 *
 * Sources (checked 2026-12-24):
 * - Vorabpauschale: § 18 InvStG, sale of fund units: § 19 InvStG, Teilfreistellung: § 20 InvStG
 * - tax rate and church tax formula: § 32d Abs. 1 EStG, Soli: § 4 SolzG 1995
 * - saver's allowance and loss offsetting: § 20 Abs. 6 and 9 EStG, § 43a Abs. 3 EStG
 * - base rates ("Basiszins"): yearly letters of the Federal Ministry of Finance; the letter of
 *   2026-01-13 sets 3,20 % for 2026, deemed received on 2027-01-04
 *
 * Everything calculated from this is an estimate – the bank's statement counts.
 */
import { cents, type Cents } from '../money/index.ts';
import { t } from '#lib/i18n/taxes/index.ts';
import type { SecurityKind } from '../db/schema.ts';

/** How gains and income of a security are taxed. */
export const TAX_CLASSES = [
	'equity_fund',
	'mixed_fund',
	'real_estate_fund',
	'foreign_real_estate_fund',
	'other_fund',
	'share',
	'standard',
	'private_sale'
] as const;
export type TaxClass = (typeof TAX_CLASSES)[number];

export const TAX_CLASS_LABELS: Record<TaxClass, string> = {
	get equity_fund() {
		return t.classes.equity_fund;
	},
	get mixed_fund() {
		return t.classes.mixed_fund;
	},
	get real_estate_fund() {
		return t.classes.real_estate_fund;
	},
	get foreign_real_estate_fund() {
		return t.classes.foreign_real_estate_fund;
	},
	get other_fund() {
		return t.classes.other_fund;
	},
	get share() {
		return t.classes.share;
	},
	get standard() {
		return t.classes.standard;
	},
	get private_sale() {
		return t.classes.private_sale;
	}
};

/** Tax-free part of fund income in percent for private investors (§ 20 Abs. 1 bis 3 InvStG). */
const EXEMPT_PERCENT: Record<TaxClass, number> = {
	equity_fund: 30,
	mixed_fund: 15,
	real_estate_fund: 60,
	foreign_real_estate_fund: 80,
	other_fund: 0,
	share: 0,
	standard: 0,
	private_sale: 0
};

export function exemptPercent(taxClass: TaxClass): number {
	return EXEMPT_PERCENT[taxClass];
}

/** Tax classes that make sense for a kind of security; the app suggests one of them. */
export function taxClassesFor(kind: SecurityKind): readonly TaxClass[] {
	switch (kind) {
		case 'stock':
			return ['share'];
		case 'bond':
			return ['standard'];
		case 'crypto':
			return ['private_sale'];
		case 'commodity':
			return ['standard', 'private_sale'];
		case 'etf':
		case 'fund':
			// ETCs (gold, oil) are often entered as ETF although they are not a fund
			return TAX_CLASSES.filter((taxClass) => taxClass !== 'share');
		case 'other':
			return TAX_CLASSES;
	}
}

/** Only investment funds have a Vorabpauschale. */
export function isFund(taxClass: TaxClass): boolean {
	return taxClass.endsWith('_fund');
}

/** The Investmentsteuergesetz in its current form applies since 2018. */
export const FIRST_ADVANCE_YEAR = 2018;

/** Published base rates in basis points (3,20 % = 320). Add the new one every January. */
export const BASE_RATES_BP: Readonly<Record<number, number>> = {
	2018: 87,
	2019: 52,
	2020: 7,
	2021: -45,
	2022: -5,
	2023: 255,
	2024: 229,
	2025: 253,
	2026: 320
};

export interface BaseRate {
	rateBp: number;
	/** `published`: bundled; `own`: entered by the user; `estimate`: the latest known year. */
	source: 'published' | 'own' | 'estimate';
	/** The year the rate was published for. */
	ofYear: number;
}

/** Base rate of a year; while it is not published yet, the latest known one as an estimate. */
export function baseRate(year: number, own: Readonly<Record<number, number>> = {}): BaseRate {
	if (year in BASE_RATES_BP)
		return { rateBp: BASE_RATES_BP[year], source: 'published', ofYear: year };
	if (year in own) return { rateBp: own[year], source: 'own', ofYear: year };
	const known = { ...own, ...BASE_RATES_BP };
	const ofYear = Math.max(
		...Object.keys(known)
			.map(Number)
			.filter((y) => y < year)
	);
	if (!Number.isFinite(ofYear)) throw new RangeError(`No base rate before ${year}`);
	return { rateBp: known[ofYear], source: 'estimate', ofYear };
}

/** Sparer-Pauschbetrag of a single person (§ 20 Abs. 9 EStG): 1.000 € since 2023, before 801 €. */
export function saverAllowance(year: number): Cents {
	return cents(year >= 2023 ? 100_000 : 80_100);
}

/**
 * Day on which the Vorabpauschale for `year` counts as received: the first working day of the
 * following year (§ 18 Abs. 3 InvStG). For 2026 this is Monday, 2027-01-04.
 */
export function advanceInflowDate(year: number): string {
	for (let day = 2; ; day++) {
		const weekday = new Date(Date.UTC(year + 1, 0, day)).getUTCDay();
		if (weekday !== 0 && weekday !== 6) return `${year + 1}-01-0${day}`;
	}
}

/** Church tax rate in percent of the income tax: 8 in Bavaria and Baden-Württemberg, else 9. */
export const CHURCH_RATES = [0, 8, 9] as const;
export type ChurchRate = (typeof CHURCH_RATES)[number];

/** Private sales stay tax-free while all gains of a year are below this (§ 23 Abs. 3 EStG). */
export const PRIVATE_SALE_LIMIT = cents(100_000);
