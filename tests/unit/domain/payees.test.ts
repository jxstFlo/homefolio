import { describe, expect, it } from 'vitest';
import { matchTier, rankPayees, type PayeeStat } from '../../../src/lib/domain/payees.ts';

function stat(
	payee: string,
	count: number,
	lastDate: string,
	lastCreatedAt = `${lastDate}T12:00:00Z`
): PayeeStat {
	return {
		payee,
		count,
		lastDate,
		lastCreatedAt,
		type: 'expense',
		categoryId: null,
		lastAmountCents: 100
	};
}

const names = (list: PayeeStat[]) => list.map((entry) => entry.payee);

describe('payee suggestions', () => {
	it('example from the request: "M" → McDonald\'s (2 bookings) before Münzautomat (1)', () => {
		const stats = [stat('Münzautomat', 1, '2026-11-30'), stat("McDonald's", 2, '2026-10-01')];
		expect(names(rankPayees(stats, 'M'))).toEqual(["McDonald's", 'Münzautomat']);
	});

	it('ignores upper and lower case', () => {
		const stats = [stat('REWE', 3, '2026-11-01'), stat('rewe city', 1, '2026-11-02')];
		expect(names(rankPayees(stats, 'rEw'))).toEqual(['REWE', 'rewe city']);
		expect(matchTier('Ärztehaus', 'ä')).toBe(0);
	});

	it('word starts come before matches inside a word – even with fewer bookings', () => {
		const stats = [
			stat('Amazon', 9, '2026-11-20'), // "ma" inside the word
			stat('Bäckerei Maier', 1, '2026-11-01'), // second word starts with "ma"
			stat('Markthalle', 2, '2026-10-01')
		];
		expect(names(rankPayees(stats, 'ma'))).toEqual(['Markthalle', 'Bäckerei Maier', 'Amazon']);
		expect(matchTier('Amazon', 'ma')).toBe(1);
		expect(matchTier('Rewe-Markt', 'markt')).toBe(0);
		expect(matchTier('H&M', 'm')).toBe(0);
	});

	it('same number of bookings: the most recently used first', () => {
		const stats = [
			stat('Metzgerei', 2, '2026-09-01'),
			stat('Media Markt', 2, '2026-11-15'),
			stat('Mensa', 2, '2026-11-15', '2026-11-15T08:00:00Z'),
			stat('Mühle', 2, '2026-11-15', '2026-11-15T18:00:00Z')
		];
		expect(names(rankPayees(stats, 'm'))).toEqual(['Mühle', 'Media Markt', 'Mensa', 'Metzgerei']);
	});

	it('returns at most five and nothing for an empty query', () => {
		const stats = Array.from({ length: 8 }, (_, i) => stat(`Markt ${i}`, i, '2026-11-01'));
		expect(names(rankPayees(stats, 'markt'))).toEqual([
			'Markt 7',
			'Markt 6',
			'Markt 5',
			'Markt 4',
			'Markt 3'
		]);
		expect(rankPayees(stats, '   ')).toEqual([]);
		expect(rankPayees(stats, 'xyz')).toEqual([]);
	});

	it('handles thousands of payees quickly enough for every keystroke', () => {
		const stats = Array.from({ length: 5000 }, (_, i) =>
			stat(`Händler ${i} Markt`, i % 17, `2026-${String((i % 12) + 1).padStart(2, '0')}-01`)
		);
		// the fastest of three rounds: other tests that run at the same time must not count
		const rounds = [1, 2, 3].map(() => {
			const start = performance.now();
			for (const query of ['h', 'hä', 'hän', 'händ', 'markt']) rankPayees(stats, query);
			return performance.now() - start;
		});
		expect(Math.min(...rounds)).toBeLessThan(100);
	});
});
