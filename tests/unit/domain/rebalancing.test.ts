import { describe, expect, it } from 'vitest';
import { cents, priceE4, quantity, units, valueCents } from '../../../src/lib/money/index.ts';
import {
	allocationStatus,
	currentAsTargets,
	depositToBalance,
	fillLargestGaps,
	formatPercentInput,
	formatPoints,
	formatShare,
	parsePercentBp,
	planRebalancing,
	type PlanItem,
	type PlanOptions
} from '../../../src/lib/domain/rebalancing.ts';

/** `euros` worth of a security with a price of `price` € (both whole numbers). */
function item(id: string, targetPercent: number, euros: number, price = 100, decimals = 6) {
	const e4 = priceE4(price * 10_000);
	const held = quantity((units(euros) as bigint) / BigInt(price));
	return {
		id,
		targetBp: targetPercent * 100,
		quantity: held,
		price: e4,
		decimals,
		valueCents: valueCents(held, e4)
	} satisfies PlanItem;
}
const options = (extra: Partial<PlanOptions> = {}): PlanOptions => ({
	depositCents: cents(0),
	allowSales: false,
	toleranceBp: 300,
	minOrderCents: cents(0),
	...extra
});
function plan(items: PlanItem[], extra: Partial<PlanOptions> = {}) {
	const result = planRebalancing(items, options(extra));
	if (result.status !== 'ok') throw new Error(`status ${result.status}`);
	return result;
}
const orders = (result: ReturnType<typeof plan>) =>
	result.orders.map((o) => [o.side, o.id, o.amountCents]);

// 10.000 €: 7.500 € world (goal 70 %), 1.500 € bonds (20 %), 1.000 € bitcoin (10 %)
const depot = () => [item('world', 70, 7500), item('bonds', 20, 1500), item('btc', 10, 1000)];

describe('fillLargestGaps', () => {
	it('closes the biggest gap first and then keeps the gaps level', () => {
		// 100 → 60 costs 40, then both go down to 50: 40 + 10 + 10 = 60
		expect(fillLargestGaps([100, 60, 10], 60)).toEqual([50, 10, 0]);
		expect(fillLargestGaps([100, 60, 10], 30)).toEqual([30, 0, 0]);
	});
	it('never loses or invents a cent', () => {
		expect(fillLargestGaps([10, 10, 10], 10)).toEqual([4, 3, 3]);
		expect(fillLargestGaps([5, 0, 3], 100)).toEqual([5, 0, 3]);
		expect(fillLargestGaps([5, 3], 0)).toEqual([0, 0]);
		for (let amount = 0; amount <= 37; amount++) {
			const parts = fillLargestGaps([17, 3, 11, 6], amount);
			expect(parts.reduce((a, b) => a + b, 0)).toBe(amount);
			parts.forEach((part, i) => expect(part).toBeLessThanOrEqual([17, 3, 11, 6][i]));
		}
	});
});

describe('allocationStatus', () => {
	it('compares the real share with the goal', () => {
		// 75 % (+5), 15 % (−5), 10 % (0)
		expect(allocationStatus(depot(), 300)).toEqual([
			{ id: 'world', shareBp: 7500, deviationBp: 500, outside: true },
			{ id: 'bonds', shareBp: 1500, deviationBp: -500, outside: true },
			{ id: 'btc', shareBp: 1000, deviationBp: 0, outside: false }
		]);
	});
	it('exactly the tolerance is still fine', () => {
		expect(allocationStatus(depot(), 500).some((s) => s.outside)).toBe(false);
		expect(allocationStatus(depot(), 499).filter((s) => s.outside)).toHaveLength(2);
	});
	it('works with an empty depot', () => {
		expect(allocationStatus([item('a', 60, 0), item('b', 40, 0)], 300)).toEqual([
			{ id: 'a', shareBp: 0, deviationBp: -6000, outside: false },
			{ id: 'b', shareBp: 0, deviationBp: -4000, outside: false }
		]);
	});
});

describe('planRebalancing: only buying', () => {
	it('puts a deposit where most is missing', () => {
		// 10.500 € afterwards → goals 7.350 / 2.100 / 1.050: gaps 0 / 600 / 50 → all into bonds
		const result = plan(depot(), { depositCents: cents(50_000) });
		expect(orders(result)).toEqual([['buy', 'bonds', 50_000]]);
		expect(result.orders[0].quantity).toBe(units(5));
		expect(result.leftoverCents).toBe(0);
		// 7.500 / 2.000 / 1.000 of 10.500 €
		expect(result.after.map((a) => a.shareBp)).toEqual([7143, 1905, 952]);
		expect(result.balanced).toBe(true);
	});
	it('spreads a big deposit so that every goal is met exactly', () => {
		// 20.000 € → 14.000 / 4.000 / 2.000
		const result = plan(depot(), { depositCents: cents(1_000_000) });
		expect(orders(result)).toEqual([
			['buy', 'world', 650_000],
			['buy', 'bonds', 250_000],
			['buy', 'btc', 100_000]
		]);
		expect(result.after.map((a) => a.shareBp)).toEqual([7000, 2000, 1000]);
	});
	it('splits a first deposit into an empty depot by the goals', () => {
		const result = plan([item('a', 70, 0), item('b', 30, 0)], { depositCents: cents(100_001) });
		expect(orders(result)).toEqual([
			['buy', 'a', 70_001],
			['buy', 'b', 30_000]
		]);
	});
	it('suggests nothing without a deposit', () => {
		const result = plan(depot());
		expect(result.orders).toEqual([]);
		expect(result.balanced).toBe(false);
	});
	it('drops orders below the minimum and gives their money to the others', () => {
		// 11.000 € → 7.700 / 2.200 / 1.100, so the gaps are 200 / 700 / 100
		const without = plan(depot(), { depositCents: cents(100_000) });
		expect(without.orders).toHaveLength(3);
		const result = plan(depot(), { depositCents: cents(100_000), minOrderCents: cents(15_000) });
		expect(result.orders.every((o) => o.amountCents >= 15_000)).toBe(true);
		expect(orders(result).map((o) => o[1])).toEqual(['world', 'bonds']);
		// both goals are met, the 100 € for bitcoin stay
		expect(result.leftoverCents).toBe(10_000);
	});
	it('keeps a deposit that is smaller than the minimum', () => {
		const result = plan(depot(), { depositCents: cents(1_000), minOrderCents: cents(2_500) });
		expect(result.orders).toEqual([]);
		expect(result.leftoverCents).toBe(1_000);
	});
	it('never buys what has the goal 0 %', () => {
		const items = [item('keep', 100, 1000), item('old', 0, 500)];
		expect(orders(plan(items, { depositCents: cents(20_000) }))).toEqual([['buy', 'keep', 20_000]]);
	});
});

describe('planRebalancing: whole units', () => {
	it('buys whole units and reports what is left', () => {
		// bonds cost 130 €: 500 € buy 3 units = 390 €, 110 € stay
		const items = [
			item('world', 70, 7500, 100, 0),
			item('bonds', 20, 1560, 130, 0),
			item('btc', 10, 1000, 100)
		];
		const result = plan(items, { depositCents: cents(50_000) });
		const bonds = result.orders.find((o) => o.id === 'bonds')!;
		expect(bonds.quantity! % units(1)).toBe(0n);
		expect(bonds.amountCents).toBe(Number(bonds.quantity! / units(1)) * 13_000);
		const spent = result.orders.reduce((sum, o) => sum + o.amountCents, 0);
		expect(spent + result.leftoverCents).toBe(50_000);
	});
	it('leaves the money when not even one unit is affordable', () => {
		const result = plan([item('a', 100, 0, 900, 0)], { depositCents: cents(50_000) });
		expect(result.orders).toEqual([]);
		expect(result.leftoverCents).toBe(50_000);
	});
	it('uses the rest for one more unit when that brings it closer', () => {
		// goals 500 / 500: 5 units of a (500 €), 1 of b (300 €); the second b would overshoot by
		// 100 € instead of missing 200 €, but only 200 € are left → they stay
		const items = [item('a', 50, 0, 100, 0), item('b', 50, 0, 300, 0)];
		const result = plan(items, { depositCents: cents(100_000) });
		expect(orders(result)).toEqual([
			['buy', 'a', 50_000],
			['buy', 'b', 30_000]
		]);
		expect(result.leftoverCents).toBe(20_000);
	});
	it('stays fast with a big deposit and a tiny price', () => {
		const cheap = { ...item('a', 50, 0, 1, 0), price: priceE4(1) };
		const result = plan([cheap, { ...cheap, id: 'b' }], { depositCents: cents(100_000_001) });
		expect(result.leftoverCents).toBeLessThanOrEqual(1);
	});
});

describe('planRebalancing: with sales', () => {
	it('sells what is over and buys what is missing', () => {
		// goals 7.000 / 2.000 / 1.000
		const result = plan(depot(), { allowSales: true });
		expect(orders(result)).toEqual([
			['sell', 'world', 50_000],
			['buy', 'bonds', 50_000]
		]);
		expect(result.orders[0].quantity).toBe(units(5));
		expect(result.after.map((a) => a.shareBp)).toEqual([7000, 2000, 1000]);
	});
	it('leaves small deviations alone', () => {
		const result = plan(depot(), { allowSales: true, toleranceBp: 500 });
		expect(result.orders).toEqual([]);
		expect(result.balanced).toBe(true);
	});
	it('sells from small surpluses when only one position is far below its goal', () => {
		// a, b, c 27 % each (goal 25 %, inside 3 points), d 19 % (goal 25 %, outside)
		const items = [
			item('a', 25, 2700),
			item('b', 25, 2700),
			item('c', 25, 2700),
			item('d', 25, 1900)
		];
		expect(orders(plan(items, { allowSales: true }))).toEqual([
			['sell', 'a', 20_000],
			['sell', 'b', 20_000],
			['sell', 'c', 20_000],
			['buy', 'd', 60_000]
		]);
	});
	it('uses the deposit before it sells anything', () => {
		// 10.714,29 € is where 7.500 € are 70 % – no sale needed
		const result = plan(depot(), { allowSales: true, depositCents: cents(71_429) });
		expect(result.orders.every((o) => o.side === 'buy')).toBe(true);
		expect(result.balanced).toBe(true);
	});
	it('sells everything of a position with the goal 0 %, also fractions', () => {
		const old = { ...item('old', 0, 0, 100, 0), quantity: quantity(units(5) / 2n) };
		old.valueCents = valueCents(old.quantity, old.price);
		const result = plan([item('keep', 100, 1000), old], { allowSales: true });
		const sale = result.orders.find((o) => o.side === 'sell')!;
		expect(sale.quantity).toBe(old.quantity);
		expect(sale.amountCents).toBe(25_000);
		expect(result.after.find((a) => a.id === 'old')!.valueCents).toBe(0);
	});
	it('never sells more than is held and never spends more than it has', () => {
		for (const decimals of [0, 6])
			for (const price of [7, 90, 333])
				for (const deposit of [0, 12_345, 700_000]) {
					const items = [
						item('a', 10, 4000, price, decimals),
						item('b', 60, 2000, 50, decimals),
						item('c', 30, 3000, price, decimals)
					];
					const result = plan(items, {
						allowSales: true,
						depositCents: cents(deposit),
						minOrderCents: cents(2_500)
					});
					let money = deposit;
					for (const order of result.orders) {
						const source = items.find((i) => i.id === order.id)!;
						if (order.side === 'sell') {
							expect(order.quantity! <= source.quantity).toBe(true);
							money += order.amountCents;
						} else money -= order.amountCents;
						expect(order.amountCents).toBeGreaterThanOrEqual(2_500);
					}
					expect(money).toBe(result.leftoverCents);
					expect(money).toBeGreaterThanOrEqual(0);
				}
	});
});

describe('planRebalancing: incomplete input', () => {
	it('needs goals that add up to 100 %', () => {
		expect(planRebalancing([], options())).toEqual({ status: 'no-targets' });
		expect(planRebalancing([item('a', 70, 100), item('b', 20, 100)], options())).toEqual({
			status: 'sum',
			sumBp: 9000
		});
	});
	it('does not guess when a held security has no price', () => {
		const items = depot();
		const noPrice: PlanItem = { ...items[1], price: null };
		expect(planRebalancing([items[0], noPrice, items[2]], options())).toEqual({
			status: 'missing-price',
			ids: ['bonds']
		});
	});
	it('a security that is not held needs no price – only the number of units is unknown', () => {
		const fresh: PlanItem = { ...item('new', 50, 0), price: null };
		const result = plan([item('a', 50, 1000), fresh], { depositCents: cents(100_000) });
		expect(result.orders).toEqual([
			{ side: 'buy', id: 'new', amountCents: 100_000, quantity: null }
		]);
	});
});

describe('depositToBalance', () => {
	it('is the deposit that fits everything without a sale', () => {
		// 7.500 € ÷ 70 % = 10.714,29 € → 714,29 € more
		expect(depositToBalance(depot())).toBe(71_429);
		expect(depositToBalance([item('a', 50, 500), item('b', 50, 500)])).toBe(0);
	});
	it('does not exist when something should be gone completely', () => {
		expect(depositToBalance([item('a', 100, 500), item('b', 0, 500)])).toBeNull();
	});
});

describe('goals as text', () => {
	it('reads and writes percentages', () => {
		expect(['70', '12,5', '33,33 %', '0', '100'].map(parsePercentBp)).toEqual([
			7000, 1250, 3333, 0, 10_000
		]);
		expect(['', '-5', '100,01', '1,234', 'viel'].map(parsePercentBp)).toEqual(Array(5).fill(null));
		expect([7000, 1250, 3333, 0].map(formatPercentInput)).toEqual(['70', '12,5', '33,33', '0']);
	});
	it('shows shares with one decimal', () => {
		expect([4678, 5500, 0].map(formatShare)).toEqual(['46,8\u00a0%', '55\u00a0%', '0\u00a0%']);
		expect([-822, 300].map(formatPoints)).toEqual(['8,2\u00a0Punkte', '3\u00a0Punkte']);
	});
	it('today as whole percents always adds up to 100', () => {
		expect(currentAsTargets([cents(100), cents(100), cents(100)])).toEqual([34, 33, 33]);
		expect(currentAsTargets([cents(0)])).toEqual([0]);
	});
});
