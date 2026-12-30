import { describe, expect, it } from 'vitest';
import { evaluateAmount, hasOperator } from '../../../src/lib/money/expression.ts';

describe('amount keypad calculator', () => {
	it('reads plain amounts like the rest of the app', () => {
		expect(evaluateAmount('12,50')).toBe(1250);
		expect(evaluateAmount('1.234,56 €')).toBe(123456);
		expect(evaluateAmount('3.5')).toBe(350);
		expect(evaluateAmount('-4,20')).toBe(-420);
	});

	it('adds and subtracts in cents', () => {
		// 12,50 + 3,80 − 1,05 = 15,25
		expect(evaluateAmount('12,50+3,80−1,05')).toBe(1525);
		// classic floating point trap: 0,10 + 0,20 = 0,30 exactly
		expect(evaluateAmount('0,1+0,2')).toBe(30);
	});

	it('multiplies and divides before adding, rounded to whole cents', () => {
		// 4 × 2,50 = 10,00
		expect(evaluateAmount('4×2,50')).toBe(1000);
		// 1,99 × 3 + 0,50 = 6,47
		expect(evaluateAmount('1,99*3+0,50')).toBe(647);
		// 10 ÷ 3 = 3,333… → 3,33
		expect(evaluateAmount('10÷3')).toBe(333);
		// only the result is rounded: 100 ÷ 3 × 3 = 100, 10 ÷ 3 × 6 = 20, 1 ÷ 3 + 1 ÷ 3 + 1 ÷ 3 = 1
		expect(evaluateAmount('100÷3×3')).toBe(10_000);
		expect(evaluateAmount('10÷3×6')).toBe(2_000);
		expect(evaluateAmount('1÷3+1÷3+1÷3')).toBe(100);
		expect(evaluateAmount('0,05×0,05×1000')).toBe(250);
		expect(evaluateAmount('-10÷4')).toBe(-250);
		// 2 ÷ 3 = 0,666… → 0,67
		expect(evaluateAmount('2/3')).toBe(67);
		// 5 + 6 ÷ 4 = 6,50
		expect(evaluateAmount('5+6:4')).toBe(650);
		// 0,125 has too many decimals for an amount
		expect(evaluateAmount('0,125×8')).toBeNull();
	});

	it('ignores a trailing operator and refuses nonsense', () => {
		expect(evaluateAmount('12,50+')).toBe(1250);
		expect(evaluateAmount('')).toBeNull();
		expect(evaluateAmount('+')).toBeNull();
		expect(evaluateAmount('5++3')).toBeNull();
		expect(evaluateAmount('5÷0')).toBeNull();
		expect(evaluateAmount('abc')).toBeNull();
	});

	it('knows when there is something to calculate', () => {
		expect(hasOperator('12,50')).toBe(false);
		expect(hasOperator('12,50+3')).toBe(true);
		expect(hasOperator('-4')).toBe(false);
	});
});
