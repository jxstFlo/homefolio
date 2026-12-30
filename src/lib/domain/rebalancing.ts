// Rebalancing calculator: compares the depot with the user's own goals ("70 % world, 20 % bonds,
// 10 % bitcoin") and works out what to buy – or, if wanted, to sell – to get back to them.
// It only calculates and never books anything. All amounts are integers in cents.

import { formatDecimal, parseDecimal } from '../money/decimal.ts';
import {
	allocateCents,
	cents,
	divRound,
	ONE_UNIT,
	PRICE_PER_CENT,
	quantity,
	quantityFromTotal,
	valueCents,
	withPercent,
	type Cents,
	type Price,
	type Quantity
} from '../money/index.ts';
import { t } from '#lib/i18n/trades/index.ts';

/** 100 % in basis points. */
export const FULL_BP = 10_000;

export interface PlanItem {
	id: string;
	/** Goal in basis points of all securities with a goal; 0 = should be sold off. */
	targetBp: number;
	quantity: Quantity;
	/** Current price in EUR; null when none is known. */
	price: Price | null;
	/** Decimals an order may have; 0 = only whole units. */
	decimals: number;
	valueCents: Cents;
}

export interface PlanOptions {
	/** New money to invest. */
	depositCents: Cents;
	/** false: only purchases (sales can cost taxes). */
	allowSales: boolean;
	/** Deviations up to this many basis points are fine. */
	toleranceBp: number;
	/** Smaller orders are not suggested. */
	minOrderCents: Cents;
}

export interface PlanOrder {
	side: 'buy' | 'sell';
	id: string;
	amountCents: Cents;
	/** null when no price is known. */
	quantity: Quantity | null;
}

export interface AllocationStatus {
	id: string;
	shareBp: number;
	/** Share − goal in basis points. */
	deviationBp: number;
	/** Further away from the goal than the tolerance. */
	outside: boolean;
}

export type RebalancingPlan =
	| { status: 'no-targets' }
	/** The goals do not add up to 100 %. */
	| { status: 'sum'; sumBp: number }
	/** Held securities without a price: their share is unknown, so nothing is calculated. */
	| { status: 'missing-price'; ids: string[] }
	| {
			status: 'ok';
			/** Sales first, then purchases; each in the order of the goals. */
			orders: PlanOrder[];
			/** Money that stays because of whole units or the minimum order. */
			leftoverCents: Cents;
			after: (AllocationStatus & { valueCents: Cents })[];
			/** After the orders everything is within the tolerance. */
			balanced: boolean;
	  };

type Valued = Pick<PlanItem, 'id' | 'targetBp' | 'valueCents'>;

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** Exact comparison in cents: |value ÷ total − goal| > tolerance. */
function isOutside(
	value: number,
	total: number,
	target: number,
	targetBp: number,
	toleranceBp: number
) {
	// A goal of 0 % is a wish of its own: whatever is left should go.
	if (targetBp === 0) return value > 0;
	return BigInt(Math.abs(value - target)) * BigInt(FULL_BP) > BigInt(total) * BigInt(toleranceBp);
}

/** Current share of every security compared with its goal. The shares add up to 100 %. */
export function allocationStatus(items: readonly Valued[], toleranceBp: number) {
	const total = sum(items.map((item) => item.valueCents));
	const shares: number[] =
		total > 0
			? allocateCents(
					cents(FULL_BP),
					items.map((item) => item.valueCents)
				)
			: items.map(() => 0);
	return items.map((item, index): AllocationStatus => {
		const target = Number(divRound(BigInt(total) * BigInt(item.targetBp), BigInt(FULL_BP)));
		return {
			id: item.id,
			shareBp: shares[index],
			deviationBp: shares[index] - item.targetBp,
			outside: isOutside(item.valueCents, total, target, item.targetBp, toleranceBp)
		};
	});
}

/**
 * Distributes `amount` over gaps so that the largest remaining gap gets as small as possible:
 * the biggest gap is closed first until it is level with the next one, and so on. No part is
 * larger than its gap; the parts add up to `amount` (or to all gaps, if that is less).
 */
export function fillLargestGaps(gaps: readonly number[], amount: number): number[] {
	const total = sum(gaps);
	if (amount >= total) return [...gaps];
	if (amount <= 0) return gaps.map(() => 0);
	const sorted = [...gaps].sort((a, b) => b - a);
	// `level` is what every touched gap still has afterwards (rounded up, so nothing is overspent)
	let level = 0;
	for (let count = 1, top = 0; count <= sorted.length; count++) {
		top += sorted[count - 1];
		const rest = top - amount;
		if (rest >= count * (sorted[count] ?? 0)) {
			level = (rest - (rest % count)) / count + (rest % count > 0 ? 1 : 0);
			break;
		}
	}
	const parts = gaps.map((gap) => Math.max(0, gap - level));
	let left = amount - sum(parts);
	for (let index = 0; left > 0; index = (index + 1) % parts.length) {
		if (parts[index] < gaps[index] && gaps[index] >= level) {
			parts[index]++;
			left--;
		}
	}
	return parts;
}

interface Purchase {
	amount: number;
	/** Whole units (only for items without decimals). */
	count: bigint;
}

const isWhole = (item: PlanItem) => item.decimals === 0 && item.price !== null;
const costOf = (item: PlanItem, count: bigint) =>
	valueCents(quantity(count * ONE_UNIT), item.price!) as number;

/** Spends up to `budget` on the gaps; whole units leave a rest, which buys one more if it helps. */
function purchases(
	items: readonly PlanItem[],
	gaps: readonly number[],
	budget: number
): Purchase[] {
	const result = fillLargestGaps(gaps, budget).map((amount, index): Purchase => {
		const item = items[index];
		if (!isWhole(item)) return { amount, count: 0n };
		const count = (BigInt(amount) * PRICE_PER_CENT) / item.price!;
		return { amount: costOf(item, count), count };
	});
	let rest = budget - sum(result.map((purchase) => purchase.amount));
	while (rest > 0) {
		// the largest remaining gap that the rest can make smaller
		const open = items
			.map((item, index) => ({ item, index, gap: gaps[index] - result[index].amount }))
			.filter(({ item, gap }) => {
				if (gap <= 0) return false;
				if (!isWhole(item)) return true;
				const unit = costOf(item, 1n);
				return unit <= rest && unit < 2 * gap;
			})
			.sort((a, b) => b.gap - a.gap || a.index - b.index);
		if (open.length === 0) break;
		const { item, index, gap } = open[0];
		const purchase = result[index];
		const before = purchase.amount;
		if (isWhole(item)) {
			// several units at once while this gap stays the largest (tiny prices)
			const lead = Math.min(rest, gap - (open[1]?.gap ?? 0));
			const count = (BigInt(Math.max(0, lead)) * PRICE_PER_CENT) / item.price!;
			purchase.count += count > 0n ? count : 1n;
			purchase.amount = costOf(item, purchase.count);
			if (purchase.amount === before) break; // a unit is worth less than a cent
			if (purchase.amount - before > rest) {
				purchase.count -= count > 0n ? count : 1n;
				purchase.amount = before;
				break;
			}
		} else {
			purchase.amount += Math.min(rest, gap);
		}
		rest -= purchase.amount - before;
	}
	return result;
}

/** Purchases without orders below the minimum: the smallest one goes, the rest is shared again. */
function planPurchases(
	items: readonly PlanItem[],
	gaps: readonly number[],
	budget: number,
	minOrder: number
): Purchase[] {
	const open = [...gaps];
	for (;;) {
		const result = purchases(items, open, budget);
		const tooSmall = result
			.map((purchase, index) => ({ amount: purchase.amount, index }))
			.filter(({ amount }) => amount > 0 && amount < minOrder)
			.sort((a, b) => a.amount - b.amount || b.index - a.index);
		if (tooSmall.length === 0) return result;
		open[tooSmall[0].index] = 0;
	}
}

function planSale(item: PlanItem, amount: number): PlanOrder | null {
	const order = (sold: Quantity, value: number): PlanOrder => ({
		side: 'sell',
		id: item.id,
		amountCents: cents(value),
		quantity: sold
	});
	if (amount <= 0) return null;
	if (amount >= item.valueCents) return order(item.quantity, item.valueCents);
	if (isWhole(item)) {
		const held = item.quantity / ONE_UNIT;
		const wanted = divRound(BigInt(amount) * PRICE_PER_CENT, item.price!);
		const count = wanted < held ? wanted : held;
		return count > 0n ? order(quantity(count * ONE_UNIT), costOf(item, count)) : null;
	}
	const sold = quantityFromTotal(cents(amount), item.price!, item.decimals);
	return order(sold < item.quantity ? sold : item.quantity, amount);
}

/**
 * How much to sell: everything above the goal where the tolerance is exceeded. If that and the
 * deposit are not enough for the positions that are too small, the small surpluses help out.
 */
function planSales(
	items: readonly PlanItem[],
	targets: readonly number[],
	total: number,
	options: PlanOptions
): number[] {
	const outside = items.map((item, index) =>
		isOutside(item.valueCents, total, targets[index], item.targetBp, options.toleranceBp)
	);
	const surplus = items.map((item, index) => Math.max(0, item.valueCents - targets[index]));
	const sales = surplus.map((amount, index) => (outside[index] ? amount : 0));
	const needed = sum(
		items.map((item, index) => (outside[index] ? Math.max(0, targets[index] - item.valueCents) : 0))
	);
	const missing = needed - options.depositCents - sum(sales);
	const extra = fillLargestGaps(
		surplus.map((amount, index) => (outside[index] ? 0 : amount)),
		missing
	);
	return sales.map((amount, index) => amount + extra[index]);
}

export function planRebalancing(items: readonly PlanItem[], options: PlanOptions): RebalancingPlan {
	if (items.length === 0) return { status: 'no-targets' };
	const sumBp = sum(items.map((item) => item.targetBp));
	if (sumBp !== FULL_BP) return { status: 'sum', sumBp };
	const unknown = items.filter((item) => item.quantity > 0n && !item.price);
	if (unknown.length > 0) return { status: 'missing-price', ids: unknown.map((item) => item.id) };

	const total = sum(items.map((item) => item.valueCents)) + options.depositCents;
	const targets = allocateCents(
		cents(total),
		items.map((item) => item.targetBp)
	);

	const sales = (options.allowSales ? planSales(items, targets, total, options) : [])
		.map((amount, index) => planSale(items[index], amount))
		.filter((order): order is PlanOrder => order !== null)
		.filter((order) => order.amountCents >= options.minOrderCents);
	const budget = options.depositCents + sum(sales.map((order) => order.amountCents));
	const gaps = items.map((item, index) => Math.max(0, targets[index] - item.valueCents));
	const bought = planPurchases(items, gaps, budget, options.minOrderCents);

	const buys = bought.flatMap((purchase, index): PlanOrder[] => {
		if (purchase.amount === 0) return [];
		const item = items[index];
		return [
			{
				side: 'buy',
				id: item.id,
				amountCents: cents(purchase.amount),
				quantity: isWhole(item)
					? quantity(purchase.count * ONE_UNIT)
					: item.price
						? quantityFromTotal(cents(purchase.amount), item.price, item.decimals)
						: null
			}
		];
	});

	const sold = new Map(sales.map((order) => [order.id, order.amountCents]));
	const values = items.map((item, index) => ({
		id: item.id,
		targetBp: item.targetBp,
		valueCents: cents(item.valueCents + bought[index].amount - (sold.get(item.id) ?? 0))
	}));
	const after = allocationStatus(values, options.toleranceBp).map((status, index) => ({
		...status,
		valueCents: values[index].valueCents
	}));
	return {
		status: 'ok',
		orders: [...sales, ...buys],
		leftoverCents: cents(budget - sum(bought.map((purchase) => purchase.amount))),
		after,
		balanced: after.every((status) => !status.outside)
	};
}

/**
 * The deposit that brings every security exactly to its goal without selling anything;
 * null when that is impossible (something with the goal 0 % is still held).
 */
export function depositToBalance(items: readonly Valued[]): Cents | null {
	const held = sum(items.map((item) => item.valueCents));
	let total = held;
	for (const { valueCents: value, targetBp } of items) {
		if (value === 0) continue;
		if (targetBp === 0) return null;
		const needed = (BigInt(value) * BigInt(FULL_BP) + BigInt(targetBp) - 1n) / BigInt(targetBp);
		total = Math.max(total, Number(needed));
	}
	return cents(total - held);
}

/** Current shares as whole percents that add up to 100 – a starting point for the goals. */
export function currentAsTargets(values: readonly Cents[]): number[] {
	return sum(values) > 0 ? allocateCents(cents(100), values) : values.map(() => 0);
}

/** "12,5" or "12,5 %" → 1250; null unless it is a percentage from 0 to 100 (two decimals). */
export function parsePercentBp(input: string): number | null {
	const bp = parseDecimal(input.replace('%', ''), 2);
	return bp !== null && bp >= 0 && bp <= FULL_BP ? bp : null;
}

/** 1250 → "12,5" (for input fields). */
export function formatPercentInput(bp: number): string {
	return formatDecimal(bp, 2, { minDecimals: 0 });
}

/** 4678 → "46,8 %", 5500 → "55 %": one decimal is enough to compare shares. */
export function formatShare(bp: number): string {
	return withPercent(formatTenths(bp));
}

/** Distance between two shares: −822 → "8,2 Punkte". */
export function formatPoints(bp: number): string {
	return t.points(formatTenths(Math.abs(bp)));
}

function formatTenths(bp: number): string {
	return formatDecimal(Number(divRound(BigInt(bp), 10n)), 1, { minDecimals: 0 });
}
