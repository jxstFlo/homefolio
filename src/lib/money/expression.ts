// The amount keypad is a small calculator: "12,50 + 3,80" or "4 × 2,50". Everything is
// calculated in whole cents (BigInt) – never with floating point numbers.
import { cents, type Cents } from './cents.ts';
import { decimalSign, divRound, parseDecimal, toSafeInteger } from './decimal.ts';

export type Operator = '+' | '-' | '×' | '÷';

/** Signs a person may type, mapped to the four operators. */
const OPERATORS: Record<string, Operator> = {
	'+': '+',
	'-': '-',
	'−': '-',
	'×': '×',
	'*': '×',
	x: '×',
	'÷': '÷',
	'/': '÷',
	':': '÷'
};

export function isOperator(char: string): boolean {
	return char in OPERATORS;
}

/** True when the text contains a calculation and not just a number. */
export function hasOperator(expression: string): boolean {
	return /\d\s*[+\-−×*x÷/:]\s*\d/.test(expression);
}

/**
 * Calculates an amount expression in the notation of the current language and returns cents.
 * Multiplication and division go first; only the final result is rounded to whole cents
 * ("100 ÷ 3 × 3" is 100).
 * Returns null for invalid input or a division by zero. A trailing operator is ignored
 * ("12,50 +" counts as 12,50).
 */
export function evaluateAmount(expression: string): Cents | null {
	const text = expression.replace(/[\s\u00a0\u202f€]/g, '');
	if (text === '') return null;

	const numbers: bigint[] = [];
	const operators: Operator[] = [];
	let current = '';
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		// a sign directly at the start belongs to the number
		if (
			isOperator(char) &&
			!(current === '' && numbers.length === 0 && (char === '-' || char === '−'))
		) {
			if (current === '') return null;
			const value = parseDecimal(current, 2);
			if (value === null) return null;
			numbers.push(BigInt(value));
			operators.push(OPERATORS[char]);
			current = '';
		} else {
			current += char;
		}
	}
	if (current === '') {
		// "12,50 +" – the last operator has no number yet
		if (operators.length === 0) return null;
		operators.pop();
	} else {
		const value = parseDecimal(current, 2);
		if (value === null) return null;
		numbers.push(BigInt(value));
	}

	// × and ÷ first, as exact fractions (values are scaled by 100: 1 € = 100)
	const terms: { top: bigint; bottom: bigint }[] = [{ top: numbers[0], bottom: 1n }];
	for (let i = 0; i < operators.length; i++) {
		const operator = operators[i];
		const next = numbers[i + 1];
		const term = terms[terms.length - 1];
		if (operator === '×') {
			term.top *= next;
			term.bottom *= 100n;
		} else if (operator === '÷') {
			if (next === 0n) return null;
			term.top *= next < 0n ? -100n : 100n;
			term.bottom *= next < 0n ? -next : next;
		} else {
			terms.push({ top: operator === '+' ? next : -next, bottom: 1n });
		}
	}
	const sum = terms.reduce((a, b) => ({
		top: a.top * b.bottom + b.top * a.bottom,
		bottom: a.bottom * b.bottom
	}));
	const total = divRound(sum.top, sum.bottom);
	try {
		return cents(toSafeInteger(total));
	} catch {
		return null;
	}
}

/**
 * What the display shows after a digit or the decimal key of the calculator: at most two decimals,
 * no second decimal sign in the same number. (The operators are handled by the form.)
 */
export function typeOnPad(expression: string, key: string): string {
	const sign = decimalSign();
	const current = expression.split(/[+\-−×*x÷/:]/).at(-1)!;
	if (key === sign) {
		if (current.includes(sign)) return expression;
		return expression + (current === '' ? `0${sign}` : sign);
	}
	if (current.includes(sign) && current.length - current.indexOf(sign) > 2) return expression;
	return current === '0' ? expression.slice(0, -1) + key : expression + key;
}
