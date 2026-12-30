import { describe, expect, it } from 'vitest';
import {
	containsName,
	parseWalletAmount,
	parseWalletLines,
	parseWalletTime,
	secondsBetween,
	startsWithName
} from '../../../src/lib/domain/wallet.ts';

describe('amount of a payment with the phone', () => {
	it.each([
		['12,50 €', 1250],
		['12,50\u00a0€', 1250],
		['€12.50', 1250],
		['12.50 EUR', 1250],
		['EUR 12,5', 1250],
		['12.5', 1250],
		['7', 700],
		['0,99 €', 99],
		['1.234,56 €', 123_456],
		['€1,234.56', 123_456],
		['1234,56', 123_456],
		['1.234.567,89 €', 123_456_789]
	])('reads %s', (text, cents) => {
		expect(parseWalletAmount(text)).toEqual({ cents, currency: null });
	});

	it.each([
		'',
		'abc',
		'1.234 €',
		'12,345',
		'1.23.45',
		'12,50 €-',
		'-12,50 €',
		'0,00 €',
		'12,50 13'
	])('asks instead of guessing: "%s"', (text) =>
		expect(parseWalletAmount(text)).toEqual({ cents: null, currency: null })
	);

	it.each([
		['$14.50', '$'],
		['14,50 CHF', 'CHF'],
		['USD 1,234.56', 'USD'],
		['£3', '£']
	])('never takes %s for euros', (text, currency) => {
		expect(parseWalletAmount(text)).toEqual({ cents: null, currency });
	});
});

describe('time of a payment', () => {
	it.each([
		['2026-12-27T18:32:05+01:00', '2026-12-27T18:32:05'],
		['2026-12-27T18:32:05Z', '2026-12-27T18:32:05'],
		['2026-12-27', '2026-12-27'],
		['27.12.2026, 18:32', '2026-12-27T18:32:00'],
		['27. Dez. 2026 um 18:32', '2026-12-27T18:32:00'],
		['3. März 2026 um 8:05:09', '2026-03-03T08:05:09']
	])('reads %s', (text, expected) => expect(parseWalletTime(text)).toBe(expected));

	it.each(['', 'heute', '2026-13-01', '31.02.2026', '0202-01-01'])('rejects "%s"', (text) =>
		expect(parseWalletTime(text)).toBeNull()
	);

	it('compares two payments only when both have a time of day', () => {
		expect(secondsBetween('2026-12-27T18:32:05', '2026-12-27T18:30:00')).toBe(125);
		expect(secondsBetween('2026-12-27', '2026-12-27T18:30:00')).toBeNull();
	});
});

describe('list of payments', () => {
	it('one line per payment, empty lines skipped, the shop may contain a semicolon', () => {
		const lines = parseWalletLines(
			'2026-12-27T18:32:05+01:00;12,50 €;Visa Debit;Bäcker; Café\r\n\r\n2026-12-28T09:00:00+01:00;3 €;Visa Debit;Kiosk\n'
		);
		expect(lines).toHaveLength(2);
		expect(lines[0]).toMatchObject({
			paidAt: '2026-12-27T18:32:05',
			amountText: '12,50 €',
			card: 'Visa Debit',
			merchant: 'Bäcker; Café'
		});
		expect(lines[1].merchant).toBe('Kiosk');
	});

	it('numbers identical lines, so both count', () => {
		const line = '27.12.2026, 18:32;2,00 €;Visa;Automat';
		expect(parseWalletLines(`${line}\n${line}`).map((l) => l.occurrence)).toEqual([0, 1]);
	});

	it('keeps a line without the expected parts – the app will ask', () => {
		expect(parseWalletLines(';;;')).toMatchObject([
			{ paidAt: null, amountText: '', card: '', merchant: '' }
		]);
	});
});

describe('comparing names', () => {
	it('whole words only', () => {
		expect(containsName('VISA Musterbank Debit', 'Musterbank')).toBe(true);
		expect(containsName('Musterbankkarte', 'Musterbank')).toBe(false);
		expect(containsName('Visa', '')).toBe(false);
		expect(startsWithName('REWE SAGT DANKE. 4711', 'Rewe')).toBe(true);
		expect(startsWithName('Rewerk', 'Rewe')).toBe(false);
		expect(startsWithName('Zum Rewe', 'Rewe')).toBe(false);
		// too short to mean anything
		expect(startsWithName('An der Ecke', 'An')).toBe(false);
	});
});
