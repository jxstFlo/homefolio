import { describe, expect, it } from 'vitest';
import {
	addQuantity,
	cents,
	divRound,
	formatPrice,
	formatQuantity,
	parsePrice,
	priceColumns,
	priceFromColumns,
	priceFromFloat,
	roundPrice,
	parseQuantity,
	priceE4,
	priceFromTotal,
	quantityFromTotal,
	fromMicro,
	quantity,
	quantityFromText,
	quantityToText,
	roundQuantity,
	subQuantity,
	units,
	valueCents
} from '../../../src/lib/money/index.ts';

const NBSP = String.fromCharCode(160);

describe('divRound', () => {
	it('rounds half away from zero', () => {
		expect(divRound(5n, 2n)).toBe(3n);
		expect(divRound(-5n, 2n)).toBe(-3n);
		expect(divRound(5n, -2n)).toBe(-3n);
		expect(divRound(7n, 3n)).toBe(2n);
		expect(divRound(8n, 3n)).toBe(3n);
		expect(divRound(0n, 3n)).toBe(0n);
		expect(() => divRound(1n, 0n)).toThrow(RangeError);
	});
});

describe('quantity', () => {
	it('parses with as many decimals as the security allows', () => {
		expect(parseQuantity('1', 6)).toBe(10n ** 18n);
		expect(parseQuantity('1,5', 6)).toBe(15n * 10n ** 17n);
		expect(parseQuantity('0,123456', 6)).toBe(123_456n * 10n ** 12n);
		expect(parseQuantity('1.250,25', 6)).toBe(125_025n * 10n ** 16n);
		expect(parseQuantity('0,1234567', 6)).toBeNull();
		expect(parseQuantity('x')).toBeNull();
		// Bitcoin: 1 satoshi = 0,00000001 BTC
		expect(parseQuantity('0,00000001', 8)).toBe(10n ** 10n);
		expect(parseQuantity('0,000000001', 8)).toBeNull();
		// Ether: 1 wei = 0,000000000000000001 ETH
		expect(parseQuantity('0,000000000000000001', 18)).toBe(1n);
		expect(parseQuantity('0,0000000000000000001', 18)).toBeNull();
		// large amounts with 18 decimals stay exact (would overflow a 64-bit integer)
		expect(parseQuantity('123.456.789,123456789012345678', 18)).toBe(
			123_456_789_123_456_789_012_345_678n
		);
	});

	it('formats without trailing zeros, up to 18 decimals', () => {
		expect(formatQuantity(fromMicro(1_000_000))).toBe('1');
		expect(formatQuantity(fromMicro(1_500_000))).toBe('1,5');
		expect(formatQuantity(fromMicro(123_456))).toBe('0,123456');
		expect(formatQuantity(fromMicro(1_250_250_000))).toBe('1.250,25');
		expect(formatQuantity(fromMicro(-2_500_000))).toBe('-2,5');
		expect(formatQuantity(quantity(10n ** 10n))).toBe('0,00000001');
		expect(formatQuantity(quantity(1n))).toBe('0,000000000000000001');
		expect(formatQuantity(quantity(1_234_567_890_123_456_789_012n))).toBe(
			'1.234,567890123456789012'
		);
	});

	it('rounds half away from zero to the decimals of the security', () => {
		const q = (text: string) => parseQuantity(text)!;
		expect(roundQuantity(q('0,123456785'), 8)).toBe(q('0,12345679'));
		expect(roundQuantity(q('0,123456784999999999'), 8)).toBe(q('0,12345678'));
		expect(roundQuantity(q('-0,123456785'), 8)).toBe(q('-0,12345679'));
		expect(roundQuantity(q('1,0000005'), 6)).toBe(q('1,000001'));
		expect(roundQuantity(q('2,5'), 0)).toBe(q('3'));
		expect(roundQuantity(q('0,000000000000000001'), 18)).toBe(1n);
		expect(() => roundQuantity(q('1'), 19)).toThrow(RangeError);
	});

	it('converts the former millionths exactly', () => {
		expect(fromMicro(1)).toBe(10n ** 12n);
		expect(fromMicro(4_050_223)).toBe(4_050_223n * 10n ** 12n);
		expect(() => fromMicro(1.5)).toThrow(TypeError);
	});

	it('is stored as text without loss', () => {
		const wei = quantity(123_456_789_123_456_789_012_345_678n);
		expect(quantityToText(wei)).toBe('123456789123456789012345678');
		expect(quantityFromText(quantityToText(wei))).toBe(wei);
		expect(quantityFromText('-5')).toBe(-5n);
		expect(() => quantityFromText('1.5')).toThrow(TypeError);
	});

	it('adds and subtracts', () => {
		expect(addQuantity(fromMicro(1_500_000), fromMicro(250_000))).toBe(fromMicro(1_750_000));
		expect(subQuantity(fromMicro(1_500_000), fromMicro(250_000))).toBe(fromMicro(1_250_000));
		expect(units(3)).toBe(fromMicro(3_000_000));
	});
});

describe('price', () => {
	it('parses prices', () => {
		expect(parsePrice('1')).toBe(priceE4(10_000));
		expect(parsePrice('123,45')).toBe(priceE4(1_234_500));
		expect(parsePrice('0,0001')).toBe(priceE4(1));
		expect(parsePrice('1.234,5678')).toBe(priceE4(12_345_678));
		// from 1 € on four decimals, below that up to twelve (cheap coins)
		expect(parsePrice('1,00001')).toBeNull();
		expect(parsePrice('0,00001')).toBe(10_000_000n);
		expect(parsePrice('0,000004915')).toBe(4_915_000n);
		expect(parsePrice('0,0000000000001')).toBeNull();
		expect(parsePrice('99.999.999.999.999')).toBeNull();
	});

	it('formats with two to four decimals, cheap coins with more', () => {
		expect(formatPrice(parsePrice('0,000004915')!)).toBe(`0,000004915${NBSP}€`);
		expect(formatPrice(priceE4(1_234_500))).toBe(`123,45${NBSP}€`);
		expect(formatPrice(priceE4(10_000))).toBe(`1,00${NBSP}€`);
		expect(formatPrice(priceE4(12_345_678))).toBe(`1.234,5678${NBSP}€`);
		expect(formatPrice(priceE4(1_234_560))).toBe(`123,456${NBSP}€`);
		expect(formatPrice(priceE4(1_234_500), 'USD')).toBe(`123,45${NBSP}USD`);
		expect(formatPrice(priceE4(1_234_500), null)).toBe('123,45');
	});
});

describe('prices below 1 €', () => {
	it('calculated prices keep six significant digits', () => {
		// 1 € for 3 units = 0,333333… €
		expect(formatPrice(priceFromTotal(cents(100), units(3)), null)).toBe('0,333333');
		// 100 € for 21.300.000 units = 0,00000469483568… €
		expect(formatPrice(priceFromTotal(cents(10_000), units(21_300_000)), null)).toBe(
			'0,00000469484'
		);
		// just below and above 1 €: 0,999999…, rounded up it is a normal price again
		expect(roundPrice(999_999_600_000n)).toBe(priceE4(10_000));
		expect(roundPrice(1_000_049_000_000n)).toBe(priceE4(10_000));
		// the smallest step
		expect(roundPrice(3n)).toBe(3n);
		// 1 cent for 10^-18 units does not fit into the database
		expect(() => priceFromTotal(cents(1), quantity(1n))).toThrow(RangeError);
	});

	it('values many cheap units: 320.000.000 × 0,000005 € = 1.600 €', () => {
		const price = parsePrice('0,000005')!;
		expect(valueCents(units(320_000_000), price)).toBe(160_000);
		expect(quantityFromTotal(cents(160_000), price)).toBe(units(320_000_000));
	});

	it('external prices become exact numbers without the noise of floats', () => {
		expect(priceFromFloat(0.000004914999932771)).toBe(parsePrice('0,000004915'));
		expect(priceFromFloat(103.12345)).toBe(priceE4(1_031_235));
		expect(priceFromFloat(0.1 + 0.2)).toBe(priceE4(3_000));
		expect(priceFromFloat(1e-13)).toBe(0n);
		expect(priceFromFloat(Number.NaN)).toBeNull();
		expect(priceFromFloat(-1)).toBeNull();
		expect(priceFromFloat(1e20)).toBeNull();
	});

	it('are stored exactly, normal prices like before', () => {
		expect(priceColumns(priceE4(1_234_500))).toEqual({ e4: 1_234_500, e12: null });
		expect(priceColumns(parsePrice('0,000005')!)).toEqual({ e4: 0, e12: 5_000_000 });
		for (const text of ['0,000005', '0,333333', '0,9999', '0,999999', '123,45']) {
			const { e4, e12 } = priceColumns(parsePrice(text)!);
			expect(formatPrice(priceFromColumns(e4, e12), null)).toBe(text);
		}
		// saved before the new column existed
		expect(priceFromColumns(1, undefined)).toBe(priceE4(1));
	});
});

describe('valueCents', () => {
	it('multiplies quantity and price', () => {
		// 10 shares × 123,45 € = 1.234,50 €
		expect(valueCents(fromMicro(10_000_000), priceE4(1_234_500))).toBe(123_450);
		// 1,5 shares × 99,99 € = 149,985 € → 149,99 €
		expect(valueCents(fromMicro(1_500_000), priceE4(999_900))).toBe(14_999);
		// 0,123456 shares × 87,6543 € = 10,8214492… € → 10,82 €
		expect(valueCents(fromMicro(123_456), priceE4(876_543))).toBe(1_082);
		// 3 shares × 0,005 € = 0,015 € → 0,02 €
		expect(valueCents(fromMicro(3_000_000), priceE4(50))).toBe(2);
		expect(valueCents(fromMicro(0), priceE4(1_234_500))).toBe(0);
	});

	it('stays exact where floating point would overflow', () => {
		// 1.000.000 shares × 50.000,00 € = 50.000.000.000,00 €
		expect(valueCents(fromMicro(1_000_000_000_000), priceE4(500_000_000))).toBe(5_000_000_000_000);
	});
});

describe('savings plan helpers', () => {
	it('calculates the quantity a fixed amount buys', () => {
		// 50,00 € at 123,45 € per share = 0,405022276… shares → 0,405022
		expect(quantityFromTotal(cents(5_000), priceE4(1_234_500))).toBe(fromMicro(405_022));
		// 100,00 € at 25,00 € = exactly 4 shares
		expect(quantityFromTotal(cents(10_000), priceE4(250_000))).toBe(units(4));
		// Bitcoin, 8 decimals: 25,00 € at 87.654,3210 € = 0,000285212… → 0,00028521
		expect(quantityFromTotal(cents(2_500), priceE4(876_543_210), 8)).toBe(
			parseQuantity('0,00028521')
		);
		// Ether, 18 decimals: 10,00 € at 3.000,00 € = 0,003333333333333333 (…33 → rounded down)
		expect(quantityFromTotal(cents(1_000), priceE4(30_000_000), 18)).toBe(
			parseQuantity('0,003333333333333333')
		);
		// 20,00 € at 3.000,00 € = 0,006666666666666667 (rounded up)
		expect(quantityFromTotal(cents(2_000), priceE4(30_000_000), 18)).toBe(
			parseQuantity('0,006666666666666667')
		);
		expect(() => quantityFromTotal(cents(5_000), priceE4(0))).toThrow(RangeError);
	});

	it('calculates the price from total and quantity', () => {
		// 1.234,50 € for 10 shares = 123,45 € per share
		expect(priceFromTotal(cents(123_450), fromMicro(10_000_000))).toBe(priceE4(1_234_500));
		// 100,00 € for 3 shares = 33,3333… € → 33,3333 €
		expect(priceFromTotal(cents(10_000), fromMicro(3_000_000))).toBe(priceE4(333_333));
		expect(() => priceFromTotal(cents(10_000), fromMicro(0))).toThrow(RangeError);
	});

	it('values tiny crypto amounts exactly', () => {
		// 0,00028521 BTC × 87.654,3210 € = 24,9998… € → 25,00 €
		expect(valueCents(parseQuantity('0,00028521')!, priceE4(876_543_210))).toBe(2_500);
		// 1 wei is worth nothing in cents
		expect(valueCents(quantity(1n), priceE4(30_000_000))).toBe(0);
		// 0,5 ETH × 3.000,00 € = 1.500,00 €
		expect(valueCents(parseQuantity('0,5')!, priceE4(30_000_000))).toBe(150_000);
	});

	it('round-trips within one cent', () => {
		const quantity = quantityFromTotal(cents(5_000), priceE4(1_234_500));
		expect(valueCents(quantity, priceE4(1_234_500))).toBe(5_000);
	});
});
