import { describe, expect, it } from 'vitest';
import { amountParts } from '../../src/lib/ui/amount-text.ts';
import { cents, formatCents, formatPercentBp } from '../../src/lib/money/index.ts';

const hidden = (text: string, typed = false) =>
	amountParts(text, typed)
		.map((part) => (part.amount ? '•' : part.text))
		.join('');

describe('amounts in a sentence', () => {
	it('are found wherever they stand', () => {
		expect(hidden(`${formatCents(cents(9495))} von ${formatCents(cents(30_000))} genutzt`)).toBe(
			'• von • genutzt'
		);
		expect(hidden(`Auf „Giro“ fehlen dafür ${formatCents(cents(-123_456))}`)).toBe(
			'Auf „Giro“ fehlen dafür •'
		);
		expect(hidden('0,123456789012345678 Stück, Kurs von 1.234,50 € auf 7 €')).toBe(
			'•, Kurs von • auf •'
		);
	});

	it('percentages stay readable, also next to an amount', () => {
		const rate = `31 Tage mit ${formatPercentBp(225)}`;
		expect(hidden(rate)).toBe(rate);
		expect(
			hidden(`${formatCents(cents(12_345))} (${formatPercentBp(-50, { signed: true })}) seit Kauf`)
		).toBe(`• (${formatPercentBp(-50, { signed: true })}) seit Kauf`);
	});

	it('dates, years, whole percentages and plain text stay readable', () => {
		for (const text of [
			'Kauf · 03.12.2026',
			'mit Solidaritätszuschlag und 9 % Kirchensteuer',
			'Vorabpauschale 2026',
			'Die ältesten 3 Stücke',
			''
		])
			expect(amountParts(text)).toEqual([{ text, amount: false }]);
	});

	it('the euro sign may stand right after the number or before it', () => {
		for (const amount of [
			'10.000€',
			'€ 10.000',
			'€10.000,50',
			'10 000 €',
			'10k €',
			'10 Tsd. €',
			'100,- €'
		])
			expect(hidden(`Puffer ${amount} bis Mai`), amount).toBe('Puffer • bis Mai');
	});

	it('typed names: also with "Euro" or "EUR" as a word', () => {
		for (const amount of [
			'10.000 Euro',
			'10.000 EUR',
			'10000euro',
			'EUR 10.000',
			'10k Euro',
			'99 Euros'
		])
			expect(hidden(`Puffer ${amount}`, true), amount).toBe('Puffer •');
		expect(hidden('Puffer (10.000 Euro)', true)).toBe('Puffer (•)');
	});

	it('ordinary names stay whole', () => {
		for (const name of [
			'Urlaub 2027',
			'2027 Europa',
			'2027 Euro-Trip',
			'Tickets Euro 2028',
			'3 Stücke Kuchen',
			'Haus 20 % Eigenkapital'
		])
			expect(hidden(name, true), name).toBe(name);
		// names of funds are not typed amounts
		for (const name of ['S&P 500 EUR Hedged', 'Staatsanleihen EUR 1-3 Jahre'])
			expect(hidden(name), name).toBe(name);
	});

	it('nothing of the text gets lost', () => {
		const text = 'Zusammen 1.000,00 € von höchstens 1.000,00 €. Tippe auf eine Bank.';
		expect(
			amountParts(text)
				.map((part) => part.text)
				.join('')
		).toBe(text);
	});
});
