import { describe, expect, it } from 'vitest';
import {
	absCents,
	addCents,
	allocateCents,
	cents,
	formatCents,
	formatPercentBp,
	mulCents,
	negateCents,
	parseCents,
	ratioBp,
	splitCentsEvenly,
	subCents,
	sumCents
} from '../../../src/lib/money/index.ts';

const NBSP = String.fromCharCode(160);

describe('cents', () => {
	it('accepts integers and rejects floats', () => {
		expect(cents(1999)).toBe(1999);
		expect(() => cents(19.99)).toThrow(TypeError);
		expect(() => cents(Number.NaN)).toThrow(TypeError);
		expect(() => cents(2 ** 53)).toThrow(TypeError);
	});
});

describe('arithmetic', () => {
	it('adds without float errors (0,10 € + 0,20 € = 0,30 €)', () => {
		expect(addCents(cents(10), cents(20))).toBe(30);
	});

	it('adds, subtracts, sums, negates', () => {
		expect(addCents(cents(123456), cents(-3456), cents(1))).toBe(120001);
		expect(subCents(cents(1000), cents(2550))).toBe(-1550);
		expect(sumCents([cents(1), cents(2), cents(3)])).toBe(6);
		expect(sumCents([])).toBe(0);
		expect(negateCents(cents(250))).toBe(-250);
		expect(Object.is(negateCents(cents(0)), 0)).toBe(true);
		expect(absCents(cents(-250))).toBe(250);
	});

	it('multiplies by a fraction and rounds half away from zero', () => {
		// 19 % of 10,00 € = 1,90 €
		expect(mulCents(cents(1000), 19, 100)).toBe(190);
		// 19 % of 0,50 € = 0,095 € → 0,10 €
		expect(mulCents(cents(50), 19, 100)).toBe(10);
		// 7 % of 0,50 € = 0,035 € → 0,04 €
		expect(mulCents(cents(50), 7, 100)).toBe(4);
		// negative amounts round away from zero as well: -0,035 € → -0,04 €
		expect(mulCents(cents(-50), 7, 100)).toBe(-4);
		// one third of 1,00 € = 0,3333… € → 0,33 €
		expect(mulCents(cents(100), 1, 3)).toBe(33);
		// two thirds of 1,00 € = 0,6666… € → 0,67 €
		expect(mulCents(cents(100), 2, 3)).toBe(67);
		expect(mulCents(cents(333), 3)).toBe(999);
	});

	it('stays exact for large amounts', () => {
		// 90.000.000.000,01 € × 99 / 100 = 89.100.000.000,0099 € → …,01 €
		expect(mulCents(cents(9_000_000_000_001), 99, 100)).toBe(8_910_000_000_001);
	});
});

describe('allocateCents', () => {
	it('splits 100,00 € into three parts that add up exactly', () => {
		const parts = allocateCents(cents(10000), [1, 1, 1]);
		expect(parts).toEqual([3334, 3333, 3333]);
		expect(sumCents(parts)).toBe(10000);
	});

	it('distributes by weight (70 / 20 / 10)', () => {
		expect(allocateCents(cents(999), [70, 20, 10])).toEqual([699, 200, 100]);
	});

	it('gives leftover cents to the largest remainders', () => {
		// 0,05 € by 1:1:1 → 1,67 cents each → 2, 2, 1
		expect(allocateCents(cents(5), [1, 1, 1])).toEqual([2, 2, 1]);
		// 1,00 € by 1:2 → 33,33 / 66,67 → 33 / 67
		expect(allocateCents(cents(100), [1, 2])).toEqual([33, 67]);
	});

	it('handles negative totals and zero weights', () => {
		const parts = allocateCents(cents(-10000), [1, 1, 1]);
		expect(parts).toEqual([-3334, -3333, -3333]);
		expect(allocateCents(cents(100), [0, 1])).toEqual([0, 100]);
		expect(Object.is(allocateCents(cents(-100), [0, 1])[0], 0)).toBe(true);
	});

	it('rejects invalid weights', () => {
		expect(() => allocateCents(cents(100), [])).toThrow(RangeError);
		expect(() => allocateCents(cents(100), [0, 0])).toThrow(RangeError);
		expect(() => allocateCents(cents(100), [1, -1])).toThrow(RangeError);
		expect(() => allocateCents(cents(100), [0.5, 1])).toThrow(TypeError);
	});

	it('splits evenly', () => {
		expect(splitCentsEvenly(cents(1000), 4)).toEqual([250, 250, 250, 250]);
		expect(splitCentsEvenly(cents(1001), 4)).toEqual([251, 250, 250, 250]);
		expect(() => splitCentsEvenly(cents(1000), 0)).toThrow(RangeError);
	});
});

describe('ratioBp', () => {
	it('calculates shares in basis points', () => {
		// 250 € of 1.000 € = 25 %
		expect(ratioBp(cents(25000), cents(100000))).toBe(2500);
		// 1 € of 3 € = 33,333… % → 33,33 %
		expect(ratioBp(cents(100), cents(300))).toBe(3333);
		// 2 € of 3 € = 66,666… % → 66,67 %
		expect(ratioBp(cents(200), cents(300))).toBe(6667);
		expect(ratioBp(cents(-50), cents(200))).toBe(-2500);
		expect(ratioBp(cents(100), cents(0))).toBeNull();
	});
});

describe('parseCents', () => {
	it.each([
		['12', 1200],
		['12,5', 1250],
		['12,50', 1250],
		['0,05', 5],
		[',5', 50],
		['1.234,56', 123456],
		['1.234.567,89', 123456789],
		['1234,56', 123456],
		['1.234', 123400],
		['-3,50', -350],
		['+3,50', 350],
		['3,50 €', 350],
		[' 1 234,56 ', 123456],
		['3.50', 350],
		['3.5', 350],
		['0', 0]
	])('parses "%s" as %i cents', (input, expected) => {
		expect(parseCents(input)).toBe(expected);
	});

	it('understands the typographic minus sign', () => {
		expect(parseCents(String.fromCharCode(0x2212) + '3,50')).toBe(-350);
	});

	it.each(['', ' ', 'abc', '1,234', '1,2,3', '1.2.3', '12,', '1,5e3', '--1', '1.23,45', '€'])(
		'rejects "%s"',
		(input) => {
			expect(parseCents(input)).toBeNull();
		}
	);

	it('rejects amounts that are too large to be exact', () => {
		expect(parseCents('99999999999999999999')).toBeNull();
	});
});

describe('formatCents', () => {
	it.each([
		[0, `0,00${NBSP}€`],
		[5, `0,05${NBSP}€`],
		[1250, `12,50${NBSP}€`],
		[123456, `1.234,56${NBSP}€`],
		[123456789, `1.234.567,89${NBSP}€`],
		[-350, `-3,50${NBSP}€`],
		[-99, `-0,99${NBSP}€`],
		[100000, `1.000,00${NBSP}€`]
	])('formats %i cents as "%s"', (amount, expected) => {
		expect(formatCents(cents(amount))).toBe(expected);
	});

	it('matches the de-DE format of the platform', () => {
		const intl = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
		expect(formatCents(cents(123456))).toBe(intl.format(1234.56));
		expect(formatCents(cents(-123456))).toBe(intl.format(-1234.56));
	});

	it('supports a plus sign and hiding the symbol', () => {
		expect(formatCents(cents(1250), { signed: true })).toBe(`+12,50${NBSP}€`);
		expect(formatCents(cents(-1250), { signed: true })).toBe(`-12,50${NBSP}€`);
		expect(formatCents(cents(0), { signed: true })).toBe(`0,00${NBSP}€`);
		expect(formatCents(cents(123456), { symbol: false })).toBe('1.234,56');
	});

	it('round-trips with parseCents', () => {
		for (const amount of [0, 1, 99, 100, 123456, -987654321]) {
			expect(parseCents(formatCents(cents(amount)))).toBe(amount);
		}
	});
});

describe('formatPercentBp', () => {
	it('formats basis points as percent', () => {
		expect(formatPercentBp(1234)).toBe(`12,34${NBSP}%`);
		expect(formatPercentBp(-50)).toBe(`-0,50${NBSP}%`);
		expect(formatPercentBp(10000, { signed: true })).toBe(`+100,00${NBSP}%`);
	});
});
