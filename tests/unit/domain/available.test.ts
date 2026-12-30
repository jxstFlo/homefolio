import { describe, expect, it } from 'vitest';
import {
	balanceWord,
	cardSettlements,
	isSpendable,
	movesOf,
	outlookEnd,
	totalsOn
} from '../../../src/lib/domain/available.ts';
import { cents } from '../../../src/lib/money/index.ts';

const move = (date: string, amount: number, accountId = 'giro') => ({
	accountId,
	date,
	amountCents: cents(amount)
});

describe('money at the end of a day', () => {
	it('adds up everything up to and including the day', () => {
		// 1.000,00 € − 200,00 € = 800,00 €; + 50,00 € − 25,50 € = 824,50 €
		const totals = totalsOn(
			[
				move('2026-12-03', 5000),
				move('2026-12-01', 100000),
				move('2026-12-02', -20000),
				move('2026-12-03', -2550)
			],
			['2026-12-03', '2026-11-30', '2026-12-02', '2026-12-10']
		);
		expect(Object.fromEntries(totals)).toEqual({
			'2026-11-30': 0,
			'2026-12-02': 80000,
			'2026-12-03': 82450,
			'2026-12-10': 82450
		});
	});

	it('moves money between two accounts, or only out of one into a depot', () => {
		const transfer = {
			type: 'transfer' as const,
			accountId: 'giro',
			toAccountId: 'savings',
			date: '2027-01-02',
			amountCents: cents(30000)
		};
		expect(movesOf(transfer)).toEqual([
			move('2027-01-02', -30000),
			move('2027-01-02', 30000, 'savings')
		]);
		expect(movesOf({ ...transfer, toAccountId: null })).toEqual([move('2027-01-02', -30000)]);
		expect(movesOf({ ...transfer, type: 'income', toAccountId: null })).toEqual([
			move('2027-01-02', 30000)
		]);
	});
});

describe('credit card settlements', () => {
	const card = { id: 'card', fundingAccountId: 'giro' };

	it('debits what was open the day before, each month only the new part', () => {
		// until 14 January 120,00 € are open; the 30,00 € of the 15th belong to February
		const list = cardSettlements({ ...card, dates: ['2027-01-15', '2027-02-15'] }, [
			move('2026-12-20', -10000, 'card'),
			move('2027-01-14', -2000, 'card'),
			move('2027-01-15', -3000, 'card')
		]);
		expect(list.map((entry) => [entry.date, entry.amountCents])).toEqual([
			['2027-01-15', 12000],
			['2027-02-15', 3000]
		]);
		expect(list[0]).toMatchObject({ type: 'transfer', accountId: 'giro', toAccountId: 'card' });
	});

	it('debits nothing while the card is not in the red', () => {
		expect(
			cardSettlements({ ...card, dates: ['2027-01-15'] }, [move('2026-12-20', 500, 'card')])
		).toEqual([]);
	});
});

describe('which accounts count', () => {
	it('counts everyday money only', () => {
		const counts = (type: Parameters<typeof balanceWord>[0], includeInNetWorth = true) =>
			isSpendable({ type, includeInNetWorth });
		expect(counts('checking')).toBe(true);
		expect(counts('savings')).toBe(true);
		expect(counts('cash')).toBe(true);
		expect(counts('credit_card')).toBe(true);
		expect(counts('checking', false)).toBe(false);
		for (const type of ['fixed_deposit', 'brokerage', 'crypto_wallet', 'asset', 'loan'] as const)
			expect(counts(type)).toBe(false);
	});

	it('names the amount of one account', () => {
		expect(balanceWord('checking')).toBe('verfügbar');
		expect(balanceWord('credit_card')).toBe('Kontostand');
		expect(balanceWord('fixed_deposit')).toBe('Kontostand');
		expect(balanceWord('brokerage')).toBeNull();
		expect(balanceWord('loan')).toBeNull();
	});
});

describe('how far the outlook goes', () => {
	it('is a month, longer for later bookings, at most a year', () => {
		expect(outlookEnd('2026-12-24', null)).toBe('2027-01-23');
		expect(outlookEnd('2026-12-24', '2026-12-30')).toBe('2027-01-23');
		expect(outlookEnd('2026-12-24', '2027-03-01')).toBe('2027-03-01');
		expect(outlookEnd('2026-12-24', '2030-01-01')).toBe('2027-12-25');
	});
});
