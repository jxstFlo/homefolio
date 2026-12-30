import { describe, expect, it } from 'vitest';
import {
	eurPriceOn,
	linkedDailyValues,
	linkedValueCents,
	parseFineness,
	parsePremium,
	unitsCompatible,
	type PriceLink
} from '../../../src/lib/domain/asset-price.ts';
import { cents, fromMicro, priceE4 } from '../../../src/lib/money/index.ts';

const link = (overrides: Partial<PriceLink>): PriceLink => ({
	quantity: fromMicro(1_000_000),
	unit: 'oz',
	priceUnit: 'oz',
	finenessE4: null,
	premiumBp: 0,
	...overrides
});

describe('value of a price-linked asset', () => {
	it('1 Unze Gold 999,9 bei 2.500,00 €/Unze = 2.499,75 €', () => {
		// 1 × 0,9999 × 2.500 = 2.499,75
		expect(linkedValueCents(link({ finenessE4: 9999 }), priceE4(25_000_000))).toBe(249_975);
	});

	it('100-g-Barren 999,9 bei 2.500,00 €/Unze = 8.036,88 €', () => {
		// 100 g ÷ 31,1034768 g = 3,21507466 Unzen × 0,9999 × 2.500 = 8.036,8829…
		const bar = link({ quantity: fromMicro(100_000_000), unit: 'g', finenessE4: 9999 });
		expect(linkedValueCents(bar, priceE4(25_000_000))).toBe(803_688);
	});

	it('1 kg Silber, 5 % Abschlag, 28,50 €/Unze = 870,48 €', () => {
		// 1.000 g ÷ 31,1034768 = 32,1507466 Unzen × 28,50 = 916,2963 × 0,95 = 870,4815
		const kilo = link({ quantity: fromMicro(1_000_000), unit: 'kg', premiumBp: -500 });
		expect(linkedValueCents(kilo, priceE4(285_000))).toBe(87_048);
	});

	it('250 g Silber 999, 8 % Aufschlag, 30,00 €/Unze = 260,16 €', () => {
		// 250 ÷ 31,1034768 = 8,0376866 × 0,999 × 30 × 1,08 = 260,1601
		const bar = link({
			quantity: fromMicro(250_000_000),
			unit: 'g',
			finenessE4: 9990,
			premiumBp: 800
		});
		expect(linkedValueCents(bar, priceE4(300_000))).toBe(26_016);
	});

	it('Ticker je Stück: 10 Stück × 12,3456 € + 2,5 % = 126,54 €', () => {
		// 10 × 12,3456 × 1,025 = 126,5424
		const pieces = link({
			quantity: fromMicro(10_000_000),
			unit: 'piece',
			priceUnit: 'piece',
			premiumBp: 250
		});
		expect(linkedValueCents(pieces, priceE4(123_456))).toBe(12_654);
	});

	it('Preis je Gramm, Menge in Kilogramm: 0,5 kg × 60,00 €/g = 30.000,00 €', () => {
		const half = link({ quantity: fromMicro(500_000), unit: 'kg', priceUnit: 'g' });
		expect(linkedValueCents(half, priceE4(600_000))).toBe(3_000_000);
	});

	it('Stück lassen sich nicht in Gewicht umrechnen', () => {
		expect(unitsCompatible('piece', 'oz')).toBe(false);
		expect(unitsCompatible('g', 'piece')).toBe(false);
		expect(unitsCompatible('kg', 'oz')).toBe(true);
		expect(linkedValueCents(link({ unit: 'piece' }), priceE4(10_000))).toBeNull();
	});
});

describe('price in EUR', () => {
	const prices = [
		{ date: '2026-11-27', close: priceE4(27_000_000) }, // 2.700,00 USD
		{ date: '2026-11-30', close: priceE4(27_540_000) } // 2.754,00 USD
	];
	const rates = [
		{ date: '2026-11-27', rateE6: 1_080_000 }, // 1 EUR = 1,08 USD
		{ date: '2026-11-30', rateE6: 1_020_000 }
	];

	it('USD mit dem EZB-Kurs: 2.700 USD ÷ 1,08 = 2.500,00 €', () => {
		expect(eurPriceOn(prices, rates, '2026-11-27')).toBe(priceE4(25_000_000));
		// weekend: last price and last rate before
		expect(eurPriceOn(prices, rates, '2026-11-29')).toBe(priceE4(25_000_000));
		// 2.754 ÷ 1,02 = 2.700,00
		expect(eurPriceOn(prices, rates, '2026-11-30')).toBe(priceE4(27_000_000));
	});

	it('2 Krugerrand (916,7) bei 2.700 USD/Unze und 1,08 = 4.583,50 €', () => {
		// 2.700 ÷ 1,08 = 2.500 €/Unze × 2 × 0,9167 = 4.583,50
		const eur = eurPriceOn(prices, rates, '2026-11-27')!;
		const coins = link({ quantity: fromMicro(2_000_000), finenessE4: 9167 });
		expect(linkedValueCents(coins, eur)).toBe(458_350);
	});

	it('no price or no rate yet: null', () => {
		expect(eurPriceOn(prices, rates, '2026-11-26')).toBeNull();
		expect(eurPriceOn(prices, [], '2026-11-30')).toBeNull();
		expect(eurPriceOn(prices, null, '2026-11-30')).toBe(priceE4(27_540_000));
	});
});

describe('history of a price-linked asset', () => {
	it('daily prices; a manual valuation wins for its own day only', () => {
		const values = linkedDailyValues({
			link: link({ quantity: fromMicro(2_000_000) }),
			start: '2026-11-25',
			to: '2026-11-29',
			startValueCents: cents(480_000),
			prices: [
				{ date: '2026-11-26', close: priceE4(25_000_000) },
				{ date: '2026-11-28', close: priceE4(25_500_000) }
			],
			rates: null,
			valuations: [{ date: '2026-11-27', valueCents: cents(490_000) }]
		});
		expect(values).toEqual([
			{ date: '2026-11-25', valueCents: 480_000 }, // no price yet: start value
			{ date: '2026-11-26', valueCents: 500_000 }, // 2 × 2.500
			{ date: '2026-11-27', valueCents: 490_000 }, // manual valuation of that day
			{ date: '2026-11-28', valueCents: 510_000 }, // 2 × 2.550
			{ date: '2026-11-29', valueCents: 510_000 } // weekend: last price
		]);
	});
});

describe('input', () => {
	it('Feingehalt in Promille', () => {
		expect(parseFineness('999,9')).toBe(9999);
		expect(parseFineness('585')).toBe(5850);
		expect(parseFineness('916,7 ‰')).toBe(9167);
		expect(parseFineness('')).toBeNull();
		expect(parseFineness('1000,1')).toBeUndefined();
		expect(parseFineness('0')).toBeUndefined();
		expect(parseFineness('99,99')).toBeUndefined(); // more than one decimal
	});

	it('Auf- und Abschlag in Prozent', () => {
		expect(parsePremium('5')).toBe(500);
		expect(parsePremium('-2,5 %')).toBe(-250);
		expect(parsePremium('')).toBe(0);
		expect(parsePremium('-100')).toBeUndefined();
		expect(parsePremium('abc')).toBeUndefined();
	});
});
