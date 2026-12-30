import { describe, expect, it } from 'vitest';
import {
	advanceInflowDate,
	baseRate,
	exemptPercent,
	saverAllowance
} from '../../../src/lib/domain/tax-rules.ts';
import {
	additionalTax,
	afterExemption,
	assess,
	capitalTax,
	NO_LOSSES
} from '../../../src/lib/domain/tax.ts';
import {
	advancePerUnit,
	advanceTwelfths,
	e10ToCents,
	previewSale,
	taxHistory,
	type TaxTrade,
	type YearPrices
} from '../../../src/lib/domain/tax-lots.ts';
import { cents, fromMicro, priceE4, units } from '../../../src/lib/money/index.ts';

const euro = (value: number) => BigInt(Math.round(value * 10_000)) * 1_000_000n;

let transfer = 0;
const trade = (
	type: TaxTrade['type'],
	date: string,
	shares: number | null,
	amount = 0,
	extra: Partial<TaxTrade> = {}
): TaxTrade => ({
	accountId: 'depot',
	date,
	type,
	quantity: shares === null ? null : fromMicro(Math.round(shares * 1_000_000)),
	amountCents: cents(amount),
	feesCents: cents(0),
	splitRatio: null,
	transferId: null,
	...extra
});

const prices =
	(table: Record<number, [number | null, number | null, number]>) =>
	(year: number): YearPrices => {
		const [start, end, rateBp] = table[year] ?? [null, null, 0];
		return {
			startPrice: start === null ? null : priceE4(Math.round(start * 10_000)),
			endPrice: end === null ? null : priceE4(Math.round(end * 10_000)),
			rateBp
		};
	};

describe('tax rules', () => {
	it('knows the published base rates and marks a missing one as an estimate', () => {
		expect(baseRate(2026)).toEqual({ rateBp: 320, source: 'published', ofYear: 2026 });
		expect(baseRate(2025).rateBp).toBe(253);
		expect(baseRate(2027)).toEqual({ rateBp: 320, source: 'estimate', ofYear: 2026 });
		expect(baseRate(2027, { 2027: 341 })).toEqual({ rateBp: 341, source: 'own', ofYear: 2027 });
		expect(baseRate(2028, { 2027: 341 })).toEqual({
			rateBp: 341,
			source: 'estimate',
			ofYear: 2027
		});
	});

	it('the Vorabpauschale arrives on the first working day of the next year', () => {
		// dates named in the letters of the Ministry of Finance
		expect(advanceInflowDate(2026)).toBe('2027-01-04');
		expect(advanceInflowDate(2025)).toBe('2026-01-02');
		expect(advanceInflowDate(2024)).toBe('2025-01-02');
		expect(advanceInflowDate(2023)).toBe('2024-01-02');
		expect(advanceInflowDate(2021)).toBe('2022-01-03');
	});

	it('exemptions and saver allowance', () => {
		expect(exemptPercent('equity_fund')).toBe(30);
		expect(exemptPercent('mixed_fund')).toBe(15);
		expect(exemptPercent('real_estate_fund')).toBe(60);
		expect(exemptPercent('foreign_real_estate_fund')).toBe(80);
		expect(exemptPercent('share')).toBe(0);
		expect(saverAllowance(2026)).toBe(100_000);
		expect(saverAllowance(2022)).toBe(80_100);
	});
});

describe('capital tax', () => {
	it('25 % plus 5,5 % Soli, fractions of a cent of the Soli are dropped', () => {
		// 156,80 € × 25 % = 39,20 €; × 5,5 % = 2,156 € → 2,15 €
		expect(capitalTax(cents(15_680), 0)).toEqual({
			incomeTaxCents: 3920,
			soliCents: 215,
			churchCents: 0,
			totalCents: 4135
		});
	});

	it('church tax lowers the income tax: e ÷ (4 + k)', () => {
		// 1.000 € ÷ 4,09 = 244,50 €; Soli 13,44 €; church 22,00 €
		expect(capitalTax(cents(100_000), 9)).toEqual({
			incomeTaxCents: 24_450,
			soliCents: 1344,
			churchCents: 2200,
			totalCents: 27_994
		});
		// 1.000 € ÷ 4,08 = 245,10 €; Soli 13,48 €; church 19,60 €
		expect(capitalTax(cents(100_000), 8).totalCents).toBe(24_510 + 1348 + 1960);
	});

	it('no tax on nothing or a loss', () => {
		expect(capitalTax(cents(0), 0).totalCents).toBe(0);
		expect(capitalTax(cents(-500), 9).totalCents).toBe(0);
	});

	it('Teilfreistellung applies to gains and losses', () => {
		expect(afterExemption(cents(22_400), 'equity_fund')).toBe(15_680);
		expect(afterExemption(cents(-10_000), 'equity_fund')).toBe(-7000);
	});
});

describe('one bank, one year', () => {
	const income = (general: number, shares = 0) => ({
		generalCents: cents(general),
		sharesCents: cents(shares)
	});

	it('uses the allowance first, then taxes the rest', () => {
		// 1.200 € interest − 1.000 € allowance = 200 € → 50,00 € + 2,75 €
		const result = assess(income(120_000), NO_LOSSES, cents(100_000), 0);
		expect(result.allowanceUsedCents).toBe(100_000);
		expect(result.allowanceLeftCents).toBe(0);
		expect(result.tax.totalCents).toBe(5275);
	});

	it('losses are offset before the allowance is touched', () => {
		const result = assess(
			income(50_000),
			{ generalCents: cents(20_000), sharesCents: cents(0) },
			cents(100_000),
			0
		);
		expect(result.incomeCents).toBe(30_000);
		expect(result.allowanceUsedCents).toBe(30_000);
		expect(result.losses.generalCents).toBe(0);
	});

	it('losses from shares only offset gains from shares', () => {
		const result = assess(income(30_000, -50_000), NO_LOSSES, cents(0), 0);
		expect(result.taxableCents).toBe(30_000);
		expect(result.losses).toEqual({ generalCents: 0, sharesCents: 50_000 });
		// … but other losses do offset gains from shares
		const other = assess(income(-20_000, 50_000), NO_LOSSES, cents(0), 0);
		expect(other.taxableCents).toBe(30_000);
	});

	it('a loss late in the year gives back tax already paid', () => {
		const context = {
			income: income(100_000),
			losses: NO_LOSSES,
			allowanceCents: cents(0),
			churchRate: 0 as const
		};
		// 1.000 € cost 263,75 € of tax; a loss of 400 € leaves 600 € → 158,25 €
		expect(additionalTax(context, income(-40_000)).taxCents).toBe(15_825 - 26_375);
	});
});

describe('Vorabpauschale per unit', () => {
	it('example with a distribution: 100 € → 100,50 €, 0,10 € paid out, base rate 1 %', () => {
		// base 0,70 €, limited to 0,50 + 0,10 = 0,60 €, minus 0,10 € = 0,50 €
		expect(advancePerUnit(euro(100), euro(100.5), euro(0.1), 100)).toBe(euro(0.5));
	});

	it('growing fund without distributions: 100 € × 3,20 % × 70 % = 2,24 €', () => {
		expect(advancePerUnit(euro(100), euro(120), 0n, 320)).toBe(euro(2.24));
	});

	it('nothing when the price fell, the distribution is higher or the rate is negative', () => {
		expect(advancePerUnit(euro(100), euro(95), 0n, 320)).toBe(0n);
		expect(advancePerUnit(euro(100), euro(110), euro(2.5), 320)).toBe(0n);
		expect(advancePerUnit(euro(100), euro(130), 0n, -45)).toBe(0n);
	});

	it('distribution of 2 € on a price of 100 € leaves 0,24 €', () => {
		expect(advancePerUnit(euro(100), euro(110), euro(2), 320)).toBe(euro(0.24));
	});

	it('one twelfth less for every full month before the purchase', () => {
		expect(advanceTwelfths('2025-07-01', 2026)).toBe(12);
		expect(advanceTwelfths('2026-01-31', 2026)).toBe(12);
		expect(advanceTwelfths('2026-03-30', 2026)).toBe(10);
		expect(advanceTwelfths('2026-04-01', 2026)).toBe(9);
		expect(advanceTwelfths('2026-12-15', 2026)).toBe(1);
	});
});

describe('tax history of a security', () => {
	it('calculates the Vorabpauschale for every purchase on its own', () => {
		const history = taxHistory(
			[
				trade('buy', '2025-05-02', 100, 900_000),
				trade('buy', '2026-07-01', 10, 105_000),
				trade('buy', '2026-12-01', 1, 11_000)
			],
			'equity_fund',
			prices({ 2025: [90, 100, 0], 2026: [100, 110, 320] }),
			'2027-01-10'
		);
		const year = history.advances.find((a) => a.year === 2026)!;
		// 224,00 € + 10 × 2,24 € × 6/12 = 11,20 € + 2,24 € × 1/12 = 0,19 €
		expect(year.lots.map((lot) => e10ToCents(lot.amountE10))).toEqual([22_400, 1120, 19]);
		expect(e10ToCents(history.lots[0].advanceE10)).toBe(22_400);
	});

	it('the running year is only a preview and not part of the lots', () => {
		const history = taxHistory(
			[trade('buy', '2025-05-02', 100, 900_000)],
			'equity_fund',
			prices({ 2025: [90, 100, 0], 2026: [100, 110, 320] }),
			'2026-12-24'
		);
		expect(history.advances.at(-1)!.year).toBe(2026);
		expect(history.lots[0].advanceE10).toBe(0n);
	});

	it('units sold during the year have no Vorabpauschale for that year', () => {
		const history = taxHistory(
			[trade('buy', '2025-02-01', 100, 900_000), trade('sell', '2026-11-01', 60, 660_000)],
			'equity_fund',
			prices({ 2025: [90, 100, 0], 2026: [100, 110, 320] }),
			'2027-02-01'
		);
		const year = history.advances.find((a) => a.year === 2026)!;
		expect(e10ToCents(year.lots[0].amountE10)).toBe(8960);
		expect(history.sales[0].advanceCents).toBe(0);
	});

	it('distributions reduce the Vorabpauschale, also when they arrive in two depots', () => {
		const history = taxHistory(
			[
				trade('buy', '2025-01-02', 100, 900_000),
				trade('buy', '2025-01-02', 50, 450_000, { accountId: 'zweites' }),
				trade('dividend', '2026-06-01', null, 10_000),
				trade('dividend', '2026-06-01', null, 5000, { accountId: 'zweites' })
			],
			'equity_fund',
			prices({ 2025: [90, 100, 0], 2026: [100, 110, 320] }),
			'2026-12-24'
		);
		const year = history.advances.at(-1)!;
		expect(year.distributionsPerUnitE10).toBe(euro(1));
		expect(year.perUnitE10).toBe(euro(1.24));
	});

	it('distributions before and after a transfer to another depot count together', () => {
		const history = taxHistory(
			[
				trade('buy', '2025-05-05', 100, 900_000),
				trade('dividend', '2026-03-10', null, 5000),
				trade('transfer_out', '2026-06-10', 100, 0, { transferId: 'umzug' }),
				trade('transfer_in', '2026-06-10', 100, 0, { transferId: 'umzug', accountId: 'zweites' }),
				trade('dividend', '2026-09-10', null, 5000, { accountId: 'zweites' })
			],
			'other_fund',
			prices({ 2025: [90, 100, 0], 2026: [100, 110, 320] }),
			'2026-12-24'
		);
		// 10.000 € × 3,20 % × 70 % = 224 € − 100 € = 124 €
		expect(e10ToCents(history.advances.at(-1)!.lots[0].amountE10)).toBe(12_400);
	});

	it('the same distribution booked a few days apart still counts once', () => {
		const history = taxHistory(
			[
				trade('buy', '2025-01-02', 100, 900_000),
				trade('buy', '2025-01-02', 50, 450_000, { accountId: 'zweites' }),
				trade('dividend', '2026-03-10', null, 5000),
				trade('dividend', '2026-03-13', null, 2500, { accountId: 'zweites' }),
				trade('dividend', '2026-06-10', null, 5000)
			],
			'equity_fund',
			prices({ 2025: [90, 100, 0], 2026: [100, 110, 320] }),
			'2026-12-24'
		);
		expect(history.advances.at(-1)!.distributionsPerUnitE10).toBe(euro(1));
	});

	it('a missing price at the start of the year gives no result instead of a wrong one', () => {
		const history = taxHistory(
			[trade('buy', '2026-05-01', 10, 100_000)],
			'equity_fund',
			prices({ 2026: [null, 110, 320] }),
			'2026-12-24'
		);
		expect(history.advances[0].perUnitE10).toBeNull();
	});

	it('a split changes units and the first price of the year', () => {
		const history = taxHistory(
			[
				trade('buy', '2025-01-02', 10, 90_000),
				trade('split', '2026-06-01', null, 0, { splitRatio: '4:1' })
			],
			'equity_fund',
			prices({ 2025: [90, 100, 0], 2026: [100, 27.5, 320] }),
			'2026-12-24'
		);
		// 40 units × 25 € × 2,24 % = 22,40 €
		expect(history.lots[0].quantity).toBe(units(40));
		expect(e10ToCents(history.advances.at(-1)!.lots[0].amountE10)).toBe(2240);
	});

	it('a split also converts a distribution that arrived in the depot before a transfer', () => {
		const history = taxHistory(
			[
				trade('buy', '2023-03-01', 182, 4_000_000),
				trade('dividend', '2024-05-30', null, 39_494),
				trade('transfer_out', '2024-11-14', 182, 0, { transferId: 'umzug' }),
				trade('transfer_in', '2024-11-14', 182, 0, { transferId: 'umzug', accountId: 'zweites' }),
				trade('split', '2024-11-28', null, 0, { splitRatio: '3:1', accountId: 'zweites' })
			],
			'other_fund',
			(year) => ({ ...prices({ 2024: [80.76, 118.13, 229] })(year), splitAdjusted: true }),
			'2024-12-24'
		);
		// 2,17 € ÷ 3 = 0,7233 €; 80,76 € × 2,29 % × 70 % = 1,29458 € − 0,72333 € = 0,57125 € × 546
		const year = history.advances.at(-1)!;
		expect(year.distributionsPerUnitE10).toBe(7_233_333_333n);
		expect(e10ToCents(year.lots[0].amountE10)).toBe(31_190);
	});

	it('a split booked in two depots converts the distribution once', () => {
		const history = taxHistory(
			[
				trade('buy', '2025-01-02', 100, 900_000),
				trade('buy', '2025-01-02', 50, 450_000, { accountId: 'zweites' }),
				trade('dividend', '2026-03-10', null, 10_000),
				trade('dividend', '2026-03-10', null, 5000, { accountId: 'zweites' }),
				trade('split', '2026-06-01', null, 0, { splitRatio: '4:1' }),
				trade('split', '2026-06-01', null, 0, { splitRatio: '4:1', accountId: 'zweites' })
			],
			'equity_fund',
			prices({ 2025: [90, 100, 0], 2026: [100, 27.5, 320] }),
			'2026-12-24'
		);
		expect(history.advances.at(-1)!.distributionsPerUnitE10).toBe(euro(0.25));
	});

	it('shares have no Vorabpauschale', () => {
		const history = taxHistory(
			[trade('buy', '2025-01-02', 10, 90_000)],
			'share',
			prices({ 2025: [90, 100, 253] }),
			'2026-12-24'
		);
		expect(history.advances).toEqual([]);
	});

	it('sells the oldest units first (not at average cost)', () => {
		const history = taxHistory(
			[
				trade('buy', '2024-01-10', 10, 100_000),
				trade('buy', '2025-01-10', 10, 200_000),
				trade('sell', '2026-02-01', 15, 375_000, { feesCents: cents(500) })
			],
			'share',
			prices({}),
			'2026-12-24'
		);
		// 15 × 250 € − 5 € − (10 × 100 € + 5 × 200 €) = 1.745 €
		expect(history.sales[0]).toMatchObject({
			proceedsCents: 374_500,
			costCents: 200_000,
			gainCents: 174_500
		});
		expect(history.lots).toHaveLength(1);
		expect(history.lots[0].quantity).toBe(units(5));
	});

	it('a transfer between own depots keeps purchase date, price and Vorabpauschalen', () => {
		const transferId = `t${++transfer}`;
		const history = taxHistory(
			[
				trade('buy', '2024-01-10', 10, 100_000),
				trade('buy', '2025-03-10', 10, 150_000),
				// average cost of the portfolio (125 €) must not be used here
				trade('transfer_in', '2026-03-01', 10, 125_000, { accountId: 'neu', transferId }),
				trade('transfer_out', '2026-03-01', 10, 0, { transferId })
			],
			'equity_fund',
			prices({ 2024: [100, 110, 229], 2025: [110, 120, 0], 2026: [120, 130, 320] }),
			'2026-12-24'
		);
		const moved = history.lots.find((lot) => lot.accountId === 'neu')!;
		expect(moved).toMatchObject({ acquired: '2024-01-10', costCents: 100_000 });
		// 10 × 100 € × 2,29 % × 70 % = 16,03 €
		expect(e10ToCents(moved.advanceE10)).toBe(1603);
	});
});

describe('Verkaufsrechner', () => {
	const context = {
		income: { generalCents: cents(0), sharesCents: cents(0) },
		losses: NO_LOSSES,
		allowanceCents: cents(0),
		churchRate: 0 as const
	};
	const lot = (acquired: string, count: number, cost: number, advance = 0) => ({
		accountId: 'depot',
		acquired,
		acquiredKnown: true,
		quantity: units(count),
		costCents: cents(cost),
		advanceE10: euro(advance)
	});

	it('fund: Vorabpauschalen reduce the gain before the Teilfreistellung', () => {
		// 13.000 − 10.000 − 600 = 2.400 €; × 70 % = 1.680 €; tax 420,00 + 23,10 = 443,10 €
		const result = previewSale({
			lots: [lot('2023-01-02', 100, 1_000_000, 600)],
			accountId: 'depot',
			taxClass: 'equity_fund',
			date: '2026-12-24',
			quantity: units(100),
			grossCents: cents(1_300_000),
			feesCents: cents(0),
			context
		});
		expect(result.sale.gainCents).toBe(240_000);
		expect(result.taxableGainCents).toBe(168_000);
		expect(result.tax!.taxCents).toBe(44_310);
		expect(result.netCents).toBe(1_255_690);
	});

	it('uses what is left of the allowance', () => {
		const result = previewSale({
			lots: [lot('2023-01-02', 100, 1_000_000)],
			accountId: 'depot',
			taxClass: 'equity_fund',
			date: '2026-12-24',
			quantity: units(100),
			grossCents: cents(1_300_000),
			feesCents: cents(0),
			context: {
				...context,
				allowanceCents: cents(100_000),
				income: { generalCents: cents(40_000), sharesCents: cents(0) }
			}
		});
		// 3.000 € × 70 % = 2.100 € − 600 € allowance left = 1.500 € → 375,00 + 20,62
		expect(result.tax!.allowanceUsedCents).toBe(60_000);
		expect(result.tax!.taxCents).toBe(39_562);
	});

	it('part of a purchase: cost and Vorabpauschale in proportion', () => {
		const result = previewSale({
			lots: [lot('2023-01-02', 100, 1_000_000, 60)],
			accountId: 'depot',
			taxClass: 'equity_fund',
			date: '2026-12-24',
			quantity: units(25),
			grossCents: cents(325_000),
			feesCents: cents(100),
			context
		});
		expect(result.sale.costCents).toBe(250_000);
		expect(result.sale.advanceCents).toBe(1500);
		expect(result.sale.gainCents).toBe(325_000 - 100 - 250_000 - 1500);
	});

	it('crypto: tax-free only after more than one year, no flat tax', () => {
		const result = previewSale({
			lots: [lot('2025-12-23', 1, 100_000), lot('2025-12-24', 1, 150_000)],
			accountId: 'depot',
			taxClass: 'private_sale',
			date: '2026-12-24',
			quantity: units(2),
			grossCents: cents(400_000),
			feesCents: cents(0),
			context
		});
		expect(result.tax).toBeNull();
		expect(result.privateSale).toEqual({ taxFreeCents: 100_000, withinYearCents: 50_000 });
		expect(result.netCents).toBe(400_000);
	});

	it('refuses to sell more than the depot holds', () => {
		expect(() =>
			previewSale({
				lots: [lot('2025-12-23', 1, 100_000)],
				accountId: 'depot',
				taxClass: 'share',
				date: '2026-12-24',
				quantity: units(2),
				grossCents: cents(1),
				feesCents: cents(0),
				context
			})
		).toThrow(RangeError);
	});
});
