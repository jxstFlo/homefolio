// Typing errors that would make the app slow or unusable.
import { describe, expect, it } from 'vitest';
import { isPlausibleDate } from '../../src/lib/dates.ts';
import { tradeSchema } from '../../src/lib/server/trade-form.ts';
import { zCents, zDate, zOptionalDate, zPositiveCents } from '../../src/lib/server/forms.ts';

describe('dates typed into forms', () => {
	it('accepts the years a household can need', () => {
		for (const date of ['1970-01-01', '2026-12-24', '2100-12-31']) {
			expect(isPlausibleDate(date)).toBe(true);
			expect(zDate.safeParse(date).success).toBe(true);
		}
	});

	it('refuses a mistyped year with a message about the year', () => {
		for (const date of ['0202-12-24', '0026-12-24', '1969-12-31', '2206-12-24']) {
			expect(isPlausibleDate(date)).toBe(false);
			expect(zDate.safeParse(date).error?.issues[0].message).toMatch(/Jahr/);
		}
		expect(zOptionalDate.safeParse('0202-12-24').success).toBe(false);
		expect(zOptionalDate.parse('')).toBeNull();
	});

	it('still refuses what is no date at all', () => {
		expect(zDate.safeParse('2026-02-30').success).toBe(false);
		expect(zDate.safeParse('').success).toBe(false);
	});
});

describe('amounts typed into forms', () => {
	it('accepts up to one billion euros, also negative', () => {
		expect(zCents.parse('1.000.000.000,00')).toBe(100_000_000_000);
		expect(zCents.parse('-1.000.000.000,00')).toBe(-100_000_000_000);
	});

	it('refuses more, so sums always stay exact', () => {
		for (const amount of ['1.000.000.000,01', '-1.000.000.000,01', '90.000.000.000.000,00'])
			expect(zCents.safeParse(amount).error?.issues[0].message).toMatch(/Milliarde/);
		expect(zPositiveCents.safeParse('90.000.000.000.000,00').success).toBe(false);
	});

	it('refuses quantity × price above it', () => {
		const trade = (quantity: string) =>
			tradeSchema.safeParse({
				type: 'buy',
				accountId: '01a2a576-0e65-7a48-b2da-de1a4ad8e7d4',
				securityId: '01a2a576-0e65-7a48-b2da-de1a4ad8e7d4',
				date: '2026-12-24',
				quantity,
				price: '1.000,00',
				amount: '',
				fees: '',
				taxes: ''
			});
		expect(trade('1.000.000').success).toBe(true); // exactly 1 billion €
		expect(trade('1.000.001').error?.issues[0].message).toMatch(/Milliarde/);
	});
});
