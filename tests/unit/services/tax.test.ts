import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '../../../src/lib/dates.ts';
import { cents, priceE4, units } from '../../../src/lib/money/index.ts';
import { previewSale } from '../../../src/lib/domain/tax-lots.ts';
import type { TaxClass } from '../../../src/lib/domain/tax-rules.ts';
import type { SecurityKind } from '../../../src/lib/db/schema.ts';
import type { PriceAdapter } from '../../../src/lib/prices/types.ts';
import { createAccount, createBank } from '../../../src/lib/server/services/accounts.ts';
import {
	createSecurity,
	createTrade,
	getSecurity,
	listPrices,
	setPrice,
	type TradeInput
} from '../../../src/lib/server/services/portfolio.ts';
import { fetchPricesFor } from '../../../src/lib/server/services/price-fetch.ts';
import {
	advancePreview,
	advanceYear,
	bankYears,
	loadTaxData,
	privateSalesOf,
	sellablePositions,
	suggestTaxClass,
	type TaxSettings
} from '../../../src/lib/server/services/tax.ts';
import {
	createCategory,
	getCategory,
	interestCategory,
	mergeCategories,
	updateCategory
} from '../../../src/lib/server/services/categories.ts';
import { advanceDue } from '../../../src/lib/server/services/tax-reminder.ts';
import { createTransaction } from '../../../src/lib/server/services/transactions.ts';
import { createHousehold } from '../../fixtures/data.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
let h: ReturnType<typeof createHousehold>;
let depot: string;

beforeEach(() => {
	test = createTestDb();
	h = createHousehold(test.db);
	depot = newDepot('Depot', h.bank);
});
afterEach(() => test.cleanup());

function newDepot(name: string, bankId: string | null) {
	return createAccount(test.db, {
		name,
		bankId,
		type: 'brokerage',
		openingBalanceCents: cents(0),
		openingDate: '2025-01-01',
		includeInNetWorth: true
	});
}

function security(name: string, kind: SecurityKind = 'etf') {
	return createSecurity(test.db, {
		name,
		isin: null,
		symbol: null,
		kind,
		currency: 'EUR',
		priceFetch: true
	});
}

function trade(
	securityId: string,
	type: TradeInput['type'],
	date: string,
	count: number | null,
	amount: number,
	extra: Partial<TradeInput> = {}
) {
	return createTrade(test.db, {
		accountId: depot,
		securityId,
		date,
		type,
		quantity: count === null ? null : units(count),
		price: null,
		amountCents: cents(amount),
		feesCents: cents(0),
		taxesCents: cents(0),
		splitRatio: null,
		note: null,
		cashAccountId: null,
		...extra
	});
}

const price = (id: string, date: string, euro: number) =>
	setPrice(test.db, id, date, priceE4(Math.round(euro * 10_000)), 'manual');

function settings(options: {
	allowance?: number;
	other?: number;
	classes?: Record<string, TaxClass>;
}): TaxSettings {
	return {
		churchRate: 0,
		ownBaseRates: {},
		allowance: (bankId) => cents(bankId === h.bank ? (options.allowance ?? 0) : 0),
		otherIncome: (bankId, year) =>
			cents(bankId === h.bank && year === 2026 ? (options.other ?? 0) : 0),
		taxClass: (id) => options.classes?.[id] ?? null
	};
}

/** 100 units bought in 2025, 100 € on 2 January 2026, 110 € now. */
function worldFund() {
	const etf = security('MSCI World ETF');
	trade(etf, 'buy', '2025-05-02', 100, 900_000, { cashAccountId: h.giro });
	price(etf, '2025-01-02', 95);
	price(etf, '2025-12-30', 100);
	price(etf, '2026-01-02', 100);
	price(etf, '2026-12-23', 110);
	return etf;
}

describe('suggested tax class', () => {
	const suggest = (name: string, kind: SecurityKind = 'etf') =>
		suggestTaxClass(test.db, getSecurity(test.db, security(name, kind))!);

	it('follows from the kind and the known composition', () => {
		expect(suggest('MSCI World ETF')).toEqual({ taxClass: 'equity_fund', sure: true });
		expect(suggest('Beispiel AG', 'stock')).toEqual({ taxClass: 'share', sure: true });
		expect(suggest('Bitcoin', 'crypto').taxClass).toBe('private_sale');
		expect(suggest('Xetra-Gold', 'commodity').taxClass).toBe('private_sale');
	});

	it('is marked as a guess when only the name helps', () => {
		expect(suggest('Muster Overnight Rate Swap')).toEqual({ taxClass: 'other_fund', sure: false });
		expect(suggest('Muster Immobilienfonds', 'fund')).toEqual({
			taxClass: 'real_estate_fund',
			sure: false
		});
		expect(suggest('Muster Zukunft')).toEqual({ taxClass: 'equity_fund', sure: false });
	});
});

describe('Vorabpauschale preview', () => {
	it('shows amount, tax, due date and the account that needs the money', () => {
		worldFund();
		const data = loadTaxData(test.db, settings({}), '2026-12-24');
		const preview = advancePreview(test.db, data, 2026);
		// 100 × 100 € × 3,20 % × 70 % = 224,00 €; × 70 % = 156,80 €; tax 39,20 + 2,15 = 41,35 €
		expect(preview).toMatchObject({
			dueDate: '2027-01-04',
			running: true,
			amountCents: 22_400,
			taxableCents: 15_680,
			taxCents: 4135
		});
		expect(preview.depots[0].settlement).toMatchObject({ id: h.giro });
		expect(preview.missing).toEqual([]);
	});

	it('uses the allowance of the new year first, not what is left of the old one', () => {
		worldFund();
		const data = loadTaxData(test.db, settings({ allowance: 10_000, other: 10_000 }), '2026-12-24');
		const preview = advancePreview(test.db, data, 2026);
		// 2026 is used up, but 156,80 € − 100,00 € (2027) = 56,80 € → 14,20 + 0,78
		expect(preview.depots[0].allowanceUsedCents).toBe(10_000);
		expect(preview.taxCents).toBe(1498);
	});

	it('names funds without a price at the start of the year instead of guessing', () => {
		const etf = security('MSCI World ETF');
		trade(etf, 'buy', '2026-05-04', 10, 100_000);
		const data = loadTaxData(test.db, settings({}), '2026-12-24');
		const preview = advancePreview(test.db, data, 2026);
		expect(preview.missing.map((p) => p.name)).toEqual(['MSCI World ETF']);
		expect(preview.taxCents).toBe(0);
	});

	it.each([
		// prices stored day by day jump at the split, a history loaded later is already converted
		['stored before the split', 100, 98],
		['already converted by the source', 25, 24.5]
	])('split 4:1 with prices %s', (_name, start, before) => {
		const etf = security('MSCI World ETF');
		trade(etf, 'buy', '2025-05-02', 10, 90_000);
		price(etf, '2026-01-02', start);
		price(etf, '2026-05-29', before);
		trade(etf, 'split', '2026-06-01', null, 0, { splitRatio: '4:1' });
		price(etf, '2026-06-01', 24.8);
		price(etf, '2026-12-23', 27.5);
		const data = loadTaxData(test.db, settings({}), '2026-12-24');
		// 40 units × 25 € × 2,24 % = 22,40 €
		expect(advancePreview(test.db, data, 2026).amountCents).toBe(2240);
	});

	it.each([
		['stored before the split', 80, 100],
		// the whole history was loaded after the split, also for the year before it
		['already converted by the source', 20, 25]
	])('the year before a split 4:1 with prices %s', (_name, start, end) => {
		const etf = security('MSCI World ETF');
		trade(etf, 'buy', '2024-05-02', 10, 70_000);
		price(etf, '2025-01-02', start);
		price(etf, '2025-12-30', end);
		price(etf, '2026-05-29', end);
		trade(etf, 'split', '2026-06-01', null, 0, { splitRatio: '4:1' });
		price(etf, '2026-06-01', 25);
		const data = loadTaxData(test.db, settings({}), '2026-12-24');
		// 10 units × 80 € × 2,53 % × 70 % = 14,17 €
		expect(advancePreview(test.db, data, 2025).amountCents).toBe(1417);
	});

	it('a split after the last price of the year is no gain', () => {
		const etf = security('MSCI World ETF');
		trade(etf, 'buy', '2025-12-30', 100, 1_000_000);
		price(etf, '2026-01-02', 100);
		price(etf, '2026-12-18', 99);
		trade(etf, 'split', '2026-12-21', null, 0, { splitRatio: '2:1' });
		const preview = () =>
			advancePreview(test.db, loadTaxData(test.db, settings({}), '2026-12-24'), 2026).amountCents;
		// 50 € → 49,50 €: the price has fallen
		expect(preview()).toBe(0);
		// one price of the new year does not change the old one
		price(etf, '2027-01-04', 49);
		const later = loadTaxData(test.db, settings({}), '2027-01-05');
		expect(advancePreview(test.db, later, 2026).amountCents).toBe(0);
	});

	it.each([
		['before New Year', '2025-12-31', 100],
		['before the first price of the year', '2026-01-03', 50]
	])('a split %s belongs to the first price already', (_name, day, first) => {
		const etf = security('MSCI World ETF');
		trade(etf, 'buy', '2025-05-02', 10, 90_000);
		price(etf, '2025-12-30', 100);
		trade(etf, 'split', day, null, 0, { splitRatio: '2:1' });
		if (first !== 100) price(etf, '2026-01-05', first);
		price(etf, '2026-12-23', 60);
		const data = loadTaxData(test.db, settings({}), '2026-12-24');
		// 20 units × 50 € × 2,24 % = 22,40 €
		expect(advancePreview(test.db, data, 2026).amountCents).toBe(2240);
	});

	it('two splits in one year', () => {
		const etf = security('MSCI World ETF');
		trade(etf, 'buy', '2025-05-02', 10, 90_000);
		price(etf, '2025-12-30', 100);
		trade(etf, 'split', '2026-01-03', null, 0, { splitRatio: '2:1' });
		price(etf, '2026-01-05', 50);
		price(etf, '2026-05-29', 50);
		trade(etf, 'split', '2026-06-01', null, 0, { splitRatio: '2:1' });
		price(etf, '2026-06-01', 25);
		price(etf, '2026-12-23', 30);
		const data = loadTaxData(test.db, settings({}), '2026-12-24');
		// 40 units × 25 € × 2,24 % = 22,40 €
		expect(advancePreview(test.db, data, 2026).amountCents).toBe(2240);
	});

	it('is announced on the start page from 30 days before it is due', () => {
		worldFund();
		expect(advanceDue(test.db, '2026-12-04')).toEqual([]);
		expect(advanceDue(test.db, '2026-12-24')).toEqual([
			{ kind: 'advance', id: '2026', date: '2027-01-04', year: 2026, taxCents: 4135 }
		]);
		expect(advanceDue(test.db, '2027-01-04')).toHaveLength(1);
		expect(advanceDue(test.db, '2027-01-05')).toEqual([]);
	});

	it('looks at the past year during January', () => {
		expect(advanceYear('2027-01-04')).toBe(2026);
		expect(advanceYear('2027-02-01')).toBe(2027);
		expect(advanceYear('2026-12-24')).toBe(2026);
	});

	it('counts as income of the new year once it was received', () => {
		worldFund();
		const before = loadTaxData(test.db, settings({ allowance: 100_000 }), '2027-01-03');
		expect(bankYears(before, 2027)[0].income.advanceCents).toBe(0);
		const after = loadTaxData(test.db, settings({ allowance: 100_000 }), '2027-01-04');
		const bank = bankYears(after, 2027)[0];
		expect(bank.income.advanceCents).toBe(15_680);
		expect(bank.assessment.allowanceLeftCents).toBe(100_000 - 15_680);
	});
});

describe('interest and the Freistellungsauftrag of the new year', () => {
	const interest = (date: string, amount: number, categoryId: string | null, auto = false) =>
		createTransaction(test.db, {
			type: 'income',
			accountId: h.savings,
			date,
			amountCents: cents(amount),
			categoryId,
			payee: 'Zinsen',
			source: auto ? 'recurring' : 'manual'
		});
	const load = (allowance: number, today: string) =>
		loadTaxData(test.db, settings({ allowance }), today);

	it('interest booked on 1 January comes before the Vorabpauschale, later interest does not', () => {
		worldFund();
		interest('2027-01-01', 5000, h.category('Zinsen'), true);
		const data = load(10_000, '2027-01-10');
		// 50 + 156,80 − 100 = 106,80 € → 26,70 + 1,46 = 28,16 €
		const preview = advancePreview(test.db, data, 2026);
		expect(preview.taxCents).toBe(2816);
		expect(preview.depots[0].allowanceUsedCents).toBe(5000);
		expect(bankYears(data, 2027)[0].assessment.tax.totalCents).toBe(2816);

		interest('2027-02-01', 5000, h.category('Zinsen'), true);
		expect(advancePreview(test.db, load(10_000, '2027-02-10'), 2026).taxCents).toBe(2816);
	});

	it('still counts when the category gets another name', () => {
		const id = h.category('Zinsen');
		const { color, icon } = getCategory(test.db, id)!;
		updateCategory(test.db, id, {
			name: 'Kapitalerträge',
			kind: 'income',
			parentId: null,
			color,
			icon
		});
		expect(interestCategory(test.db)?.id).toBe(id);
		interest('2026-06-01', 30_000, id);
		// a payout of the app counts whatever its category is, and only once
		interest('2026-07-01', 1000, null, true);
		interest('2026-08-01', 1000, id, true);
		// a salary whose standing order was deleted afterwards is no interest
		createTransaction(test.db, {
			type: 'income',
			accountId: h.giro,
			date: '2026-09-01',
			amountCents: cents(250_000),
			categoryId: h.category('Gehalt'),
			payee: 'Arbeitgeber',
			source: 'recurring'
		});
		expect(bankYears(load(0, '2026-12-24'), 2026)[0].income.interestCents).toBe(32_000);
	});

	it('merging into a new category is like renaming, into a used one it is refused', () => {
		const create = (name: string) =>
			createCategory(test.db, {
				name,
				kind: 'income',
				parentId: null,
				color: '#0e9384',
				icon: 'percent'
			});
		const [empty, used] = [create('Kapitalerträge'), create('Gemischtes')];
		interest('2026-05-01', 700, used);
		interest('2026-06-01', 30_000, h.category('Zinsen'));
		mergeCategories(test.db, h.category('Zinsen'), empty);
		expect(interestCategory(test.db)?.id).toBe(empty);
		expect(() => mergeCategories(test.db, empty, used)).toThrow('zählen in der Steuer als Zinsen');
		expect(bankYears(load(0, '2026-12-24'), 2026)[0].income.interestCents).toBe(30_000);
	});

	it('subcategories stay below the interest category when it is merged', () => {
		const create = (name: string, parentId: string | null) =>
			createCategory(test.db, {
				name,
				kind: 'income',
				parentId,
				color: '#0e9384',
				icon: 'percent'
			});
		interest('2026-06-01', 1234, create('Tagesgeld', h.category('Zinsen')));
		const sub = create('Erträge', create('Kapital', null));
		const total = () => bankYears(load(0, '2026-12-24'), 2026)[0].income.interestCents;
		expect(() => mergeCategories(test.db, h.category('Zinsen'), sub)).toThrow('Unterkategorien');
		expect(total()).toBe(1234);
		mergeCategories(test.db, h.category('Zinsen'), create('Kapitalerträge', null));
		expect(total()).toBe(1234);
	});
});

describe('a bank in one year', () => {
	it('adds up interest, dividends and sales', () => {
		createTransaction(test.db, {
			type: 'income',
			accountId: h.savings,
			date: '2026-06-01',
			amountCents: cents(30_000),
			categoryId: h.category('Zinsen'),
			payee: 'Zinsen'
		});
		const etf = worldFund();
		trade(etf, 'dividend', '2026-06-10', null, 10_000);
		trade(etf, 'sell', '2026-10-01', 50, 550_000);
		const data = loadTaxData(test.db, settings({ allowance: 100_000 }), '2026-12-24');
		const [bank] = bankYears(data, 2026);
		expect(bank.income.interestCents).toBe(30_000);
		expect(bank.income.dividendsGrossCents).toBe(10_000);
		expect(bank.income.dividendsCents).toBe(7000);
		// Vorabpauschale 2025 for 50 units: from 95 € to 100 €, 95 × 2,53 % × 70 % = 1,68245 €
		// × 8/12 (bought in May) = 1,12163 € × 50 = 56,08 €
		// gain 5.500 − 4.500 − 56,08 = 943,92 €; × 70 % = 660,74 €
		expect(bank.income.salesCents).toBe(66_074);
		// 2025's Vorabpauschale was received in January 2026: 112,16 € × 70 % = 78,51 €
		expect(bank.income.advanceCents).toBe(7851);
		// 300 + 70 + 660,74 + 78,51 = 1.109,25 € − 1.000 € = 109,25 € → 27,31 + 1,50
		expect(bank.assessment.taxableCents).toBe(10_925);
		expect(bank.assessment.tax.totalCents).toBe(2881);
	});

	it('keeps the banks apart and carries losses into the next year', () => {
		const other = createBank(test.db, { name: 'Zweitbank', short: 'ZB', color: '#2f55d4' });
		const second = newDepot('Zweites Depot', other);
		const share = security('Beispiel AG', 'stock');
		trade(share, 'buy', '2025-02-03', 10, 100_000, { accountId: second });
		trade(share, 'sell', '2025-08-01', 10, 60_000, { accountId: second });
		const data = loadTaxData(test.db, settings({ allowance: 100_000 }), '2026-12-24');
		const rows = bankYears(data, 2026);
		expect(rows.find((r) => r.bankId === h.bank)!.assessment.losses.sharesCents).toBe(0);
		expect(rows.find((r) => r.bankId === other)!.assessment.losses.sharesCents).toBe(40_000);
	});

	it('shares the tax out between interest, dividends and sales', () => {
		createTransaction(test.db, {
			type: 'income',
			accountId: h.savings,
			date: '2026-06-01',
			amountCents: cents(30_000),
			categoryId: h.category('Zinsen'),
			payee: 'Zinsen'
		});
		const share = security('Beispiel AG', 'stock');
		trade(share, 'buy', '2026-02-03', 10, 100_000);
		trade(share, 'dividend', '2026-05-04', null, 10_000);
		trade(share, 'sell', '2026-08-03', 10, 120_000);
		const data = loadTaxData(test.db, settings({ allowance: 10_000 }), '2026-12-24');
		const [bank] = bankYears(data, 2026);
		// 300 + 100 + 200 − 100 = 500 € → 125,00 + 6,87 = 131,87 €, shared out 3 : 1 : 2
		expect(bank.assessment.tax.totalCents).toBe(13_187);
		expect(bank.taxBySource).toEqual({
			interestCents: 6593,
			dividendsCents: 2198,
			salesCents: 4396,
			advanceCents: 0,
			otherCents: 0
		});
		expect(bank.income.salesGrossCents).toBe(20_000);
	});

	it('leaves crypto out', () => {
		const coin = security('Bitcoin', 'crypto');
		trade(coin, 'buy', '2026-01-10', 1, 100_000);
		trade(coin, 'sell', '2026-03-10', 1, 300_000);
		const data = loadTaxData(test.db, settings({}), '2026-12-24');
		expect(bankYears(data, 2026)).toEqual([]);
		// sold after two months: 2.000 € gain within the holding period
		expect(privateSalesOf(data, 2026)).toEqual({ taxFreeCents: 0, withinYearCents: 200_000 });
		expect(privateSalesOf(data, 2025)).toBeNull();
	});
});

describe('sale calculator', () => {
	it('gets lots, price and the bank so far', () => {
		worldFund();
		const data = loadTaxData(
			test.db,
			settings({ allowance: 100_000, other: 80_000 }),
			'2026-12-24'
		);
		const [position] = sellablePositions(test.db, data);
		expect(position).toMatchObject({ price: priceE4(1_100_000), quantity: units(100) });
		const result = previewSale({
			lots: position.lots,
			accountId: position.accountId,
			taxClass: position.taxClass,
			date: '2026-12-24',
			quantity: units(100),
			grossCents: cents(1_100_000),
			feesCents: cents(0),
			context: position.context
		});
		// 11.000 − 9.000 − 112,16 = 1.887,84 €; × 70 % = 1.321,49 €
		expect(result.taxableGainCents).toBe(132_149);
		// used so far: 800 € + 78,51 € Vorabpauschale 2025, so 121,49 € of the allowance are left
		// 1.321,49 − 121,49 = 1.200,00 € → 300,00 + 16,50
		expect(result.tax!.allowanceUsedCents).toBe(12_149);
		expect(result.tax!.taxCents).toBe(31_650);
		expect(result.netCents).toBe(1_100_000 - 31_650);
	});
});

describe('prices for the Vorabpauschale', () => {
	it('are loaded from the start of the year in which a fund was bought', async () => {
		const etf = security('MSCI World ETF');
		trade(etf, 'buy', '2025-05-02', 10, 100_000);
		// one price a week without gaps, the last one on 2026-12-24
		const weekly: string[] = [];
		for (let day = '2025-01-02'; day <= '2026-12-24'; day = addDays(day, 7)) weekly.push(day);
		const asked: string[] = [];
		const adapter: PriceAdapter = {
			search: async () => [{ symbol: 'TEST.DE', name: 'Test', exchange: null }],
			getDailyCloses: async (_symbol, from) => {
				asked.push(from);
				return {
					currency: 'EUR',
					closes: weekly
						.filter((date) => date >= from)
						.map((date) => ({ date, close: priceE4(1_000_000) }))
				};
			}
		};
		await fetchPricesFor(
			test.db,
			{ ...getSecurity(test.db, etf)!, symbol: 'TEST.DE' },
			adapter,
			'2026-12-24'
		);
		await fetchPricesFor(
			test.db,
			{ ...getSecurity(test.db, etf)!, symbol: 'TEST.DE' },
			adapter,
			'2026-12-24'
		);
		// the second time only the last days are refreshed
		expect(asked).toEqual(['2025-01-01', '2026-12-19']);
		expect(listPrices(test.db, etf).at(-1)!.date).toBe('2025-01-02');
	});
});
