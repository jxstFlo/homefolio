import { describe, expect, it } from 'vitest';
import { priceAfterSplits, pricesAsTraded } from '../../../src/lib/domain/split-prices.ts';
import { priceE4 } from '../../../src/lib/money/index.ts';

const list = (...days: [string, number][]) =>
	days.map(([date, euro]) => ({ date, close: priceE4(euro * 10_000) }));
const euros = (prices: { close: bigint }[]) => prices.map((price) => Number(price.close) / 1e12);
const first = { date: '2026-03-02', next: 4, previous: 1 };
const second = { date: '2026-06-01', next: 1, previous: 10 };

describe('prices around a split', () => {
	it('keeps prices as they were paid and multiplies recalculated ones back', () => {
		const paid = list(['2026-02-26', 400], ['2026-02-27', 408], ['2026-03-02', 101]);
		expect(euros(pricesAsTraded(paid, [first]))).toEqual([400, 408, 101]);
		const recalculated = list(['2026-02-26', 100], ['2026-02-27', 102], ['2026-03-02', 101]);
		expect(euros(pricesAsTraded(recalculated, [first]))).toEqual([400, 408, 101]);
		// a purchase price in the middle of recalculated prices
		const mixed = list(
			['2026-02-25', 99],
			['2026-02-26', 400],
			['2026-02-27', 102],
			['2026-03-02', 101]
		);
		expect(euros(pricesAsTraded(mixed, [first]))).toEqual([396, 400, 408, 101]);
	});

	it('tells several splits apart', () => {
		// paid: 400 → 4:1 → 100 → 1:10 → 1.000
		const paid = list(
			['2026-02-27', 400],
			['2026-03-02', 100],
			['2026-05-29', 100],
			[second.date, 1000]
		);
		expect(euros(pricesAsTraded(paid, [second, first]))).toEqual([400, 100, 100, 1000]);
		// recalculated for both: every day 1.000
		const both = list(['2026-02-27', 1000], ['2026-03-02', 1000], [second.date, 1000]);
		expect(euros(pricesAsTraded(both, [first, second]))).toEqual([400, 100, 1000]);
	});

	it('leaves everything alone without a price since the split or with a tiny ratio', () => {
		const before = list(['2026-02-27', 400]);
		expect(euros(pricesAsTraded(before, [first]))).toEqual([400]);
		const bonus = { date: '2026-03-02', next: 11, previous: 10 };
		const small = list(['2026-02-27', 110], ['2026-03-02', 100]);
		expect(euros(pricesAsTraded(small, [bonus]))).toEqual([110, 100]);
	});

	it('divides an old price that still counts after the split', () => {
		const [price] = list(['2026-02-27', 400]);
		expect(priceAfterSplits(price, [first, second], '2026-03-01')).toBe(priceE4(4_000_000));
		expect(priceAfterSplits(price, [first, second], '2026-03-02')).toBe(priceE4(1_000_000));
		// ÷ 4, then × 10
		expect(priceAfterSplits(price, [first, second], '2026-06-01')).toBe(priceE4(10_000_000));
	});
});
