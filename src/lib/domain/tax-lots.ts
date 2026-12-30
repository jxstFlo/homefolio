/**
 * Tax view of the depot. Unlike the portfolio pages (average cost) the tax law sells the oldest
 * units first (FIFO, § 20 Abs. 4 Satz 7 EStG, per depot). Every purchase is a lot that also
 * remembers the Vorabpauschalen already taxed, because they reduce the gain of a later sale
 * (§ 19 Abs. 1 InvStG).
 */
import type { TradeType } from '../db/schema.ts';
import { addDays, addMonths } from '../dates.ts';
import {
	cents,
	quantity as toQuantity,
	ZERO_CENTS,
	ZERO_QUANTITY,
	type Cents,
	type Price,
	type Quantity
} from '../money/index.ts';
import { divRound } from '../money/decimal.ts';
import { parseSplitRatio } from './portfolio.ts';
import { additionalTax, afterExemption, type AdditionalTax, type TaxContext } from './tax.ts';
import { FIRST_ADVANCE_YEAR, isFund, type TaxClass } from './tax-rules.ts';

/** Euro amounts with ten decimals – a Vorabpauschale per unit is far below one cent. */
export type EuroE10 = bigint;
const E10_PER_CENT = 100_000_000n;
/** A price has twelve decimals. */
const PRICE_PER_E10 = 100n;
const ONE = 10n ** 18n;
/** Banks book the same distribution a few days apart; the next one comes weeks later. */
const SAME_DISTRIBUTION_DAYS = 10;

export function e10ToCents(value: EuroE10): Cents {
	return cents(Number(divRound(value, E10_PER_CENT)));
}

export interface TaxTrade {
	accountId: string;
	date: string;
	type: TradeType;
	quantity: Quantity | null;
	amountCents: Cents;
	feesCents: Cents;
	splitRatio: string | null;
	transferId: string | null;
}

export interface Lot {
	accountId: string;
	/** Date of purchase; moves along with a transfer between own depots. */
	acquired: string;
	/** false for a delivery from outside: the app only knows the day it arrived. */
	acquiredKnown: boolean;
	quantity: Quantity;
	/** Purchase price incl. fees of the units still held. */
	costCents: Cents;
	/** Vorabpauschalen of past years for the units still held, before Teilfreistellung. */
	advanceE10: EuroE10;
}

/** Prices in EUR that the Vorabpauschale of a year needs. */
export interface YearPrices {
	/** First price of the calendar year. */
	startPrice: Price | null;
	/** Last price of the calendar year (or the latest one while the year is running). */
	endPrice: Price | null;
	rateBp: number;
	/** The first price is already converted to the units after a split of that year. */
	splitAdjusted?: boolean;
}

/**
 * Vorabpauschale per unit for a full year (§ 18 Abs. 1 InvStG):
 * base = first price × base rate × 70 %, at most the gain in value plus distributions;
 * distributions of the year are deducted, never below zero.
 */
export function advancePerUnit(
	start: EuroE10,
	end: EuroE10,
	distributions: EuroE10,
	rateBp: number
): EuroE10 {
	if (rateBp <= 0) return 0n;
	const base = divRound(start * BigInt(rateBp) * 70n, 1_000_000n);
	const cap = end - start + distributions;
	const limited = cap < base ? cap : base;
	return limited > distributions ? limited - distributions : 0n;
}

/** Twelfths that count: one less for every full month before the month of purchase. */
export function advanceTwelfths(acquired: string, year: number): number {
	return acquired.startsWith(String(year)) ? 13 - Number(acquired.slice(5, 7)) : 12;
}

export interface LotAdvance {
	accountId: string;
	acquired: string;
	quantity: Quantity;
	twelfths: number;
	amountE10: EuroE10;
}

export interface YearAdvance {
	year: number;
	/** null: a price is missing, nothing could be calculated. */
	perUnitE10: EuroE10 | null;
	distributionsPerUnitE10: EuroE10;
	/** First price of the year in units after splits. */
	startE10: EuroE10 | null;
	endE10: EuroE10 | null;
	rateBp: number;
	lots: LotAdvance[];
}

export interface SalePart {
	acquired: string;
	acquiredKnown: boolean;
	quantity: Quantity;
	costCents: Cents;
	advanceE10: EuroE10;
}

export interface TaxSale {
	accountId: string;
	date: string;
	quantity: Quantity;
	/** Proceeds after sale fees. */
	proceedsCents: Cents;
	costCents: Cents;
	/** Vorabpauschalen already taxed, deducted from the gain. */
	advanceCents: Cents;
	/** proceeds − cost − advance, before Teilfreistellung. */
	gainCents: Cents;
	parts: SalePart[];
}

/** Takes units from the oldest lots of a depot. Returns what was taken and what is left. */
export function takeFifo(
	lots: readonly Lot[],
	accountId: string,
	wanted: Quantity
): { taken: Lot[]; left: Lot[] } {
	const taken: Lot[] = [];
	const left: Lot[] = [];
	let open: bigint = wanted;
	for (const lot of lots) {
		if (lot.accountId !== accountId || open === 0n) {
			left.push(lot);
			continue;
		}
		if (lot.quantity <= open) {
			taken.push(lot);
			open -= lot.quantity;
			continue;
		}
		const cost = cents(Number(divRound(BigInt(lot.costCents) * open, lot.quantity)));
		const advance = divRound(lot.advanceE10 * open, lot.quantity);
		taken.push({ ...lot, quantity: toQuantity(open), costCents: cost, advanceE10: advance });
		left.push({
			...lot,
			quantity: toQuantity(lot.quantity - open),
			costCents: cents(lot.costCents - cost),
			advanceE10: lot.advanceE10 - advance
		});
		open = 0n;
	}
	if (open > 0n) throw new RangeError('Not enough units in this depot');
	return { taken, left };
}

export function saleOf(
	taken: readonly Lot[],
	accountId: string,
	date: string,
	proceedsCents: Cents
): TaxSale {
	const cost = cents(taken.reduce((sum, lot) => sum + lot.costCents, 0));
	const advance = e10ToCents(taken.reduce((sum, lot) => sum + lot.advanceE10, 0n));
	return {
		accountId,
		date,
		quantity: toQuantity(taken.reduce((sum, lot) => sum + lot.quantity, 0n)),
		proceedsCents,
		costCents: cost,
		advanceCents: advance,
		gainCents: cents(proceedsCents - cost - advance),
		parts: taken.map(({ acquired, acquiredKnown, quantity, costCents, advanceE10 }) => ({
			acquired,
			acquiredKnown,
			quantity,
			costCents,
			advanceE10
		}))
	};
}

/** Both legs of a transfer next to each other (the outgoing one first), else by date. */
function chronological(trades: readonly TaxTrade[]): TaxTrade[] {
	const sorted = [...trades].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
	const result: TaxTrade[] = [];
	for (const trade of sorted) {
		if (!trade.transferId) result.push(trade);
		else if (trade.type === 'transfer_out') {
			result.push(trade);
			const target = sorted.find(
				(t) => t.transferId === trade.transferId && t.type === 'transfer_in'
			);
			if (target) result.push(target);
		} else if (
			!sorted.some((t) => t.transferId === trade.transferId && t.type === 'transfer_out')
		) {
			result.push(trade);
		}
	}
	return result;
}

export interface TaxHistory {
	/** Units held on `asOf`, oldest first within each depot. */
	lots: Lot[];
	sales: TaxSale[];
	/** Vorabpauschale per year; the last entry is a preview if the year is still running. */
	advances: YearAdvance[];
}

/**
 * Replays all transactions of one security up to and including `asOf`. At the end of every
 * year the Vorabpauschale is calculated for the units held on 31 December; units sold during
 * the year have none. For the year of `asOf` it is a preview with the units held on that day
 * and is not added to the lots.
 */
export function taxHistory(
	trades: readonly TaxTrade[],
	taxClass: TaxClass,
	pricesOf: (year: number) => YearPrices,
	asOf: string
): TaxHistory {
	const relevant = chronological(trades.filter((trade) => trade.date <= asOf));
	const history: TaxHistory = { lots: [], sales: [], advances: [] };
	if (relevant.length === 0) return history;

	const transit = new Map<string, Lot[]>();
	/** Distributions of the running year, each with what arrived per unit in every depot. */
	let distributions: { date: string; byDepot: Map<string, EuroE10> }[] = [];
	/** Splits of the running year: factor new/old for the first price of the year. */
	let split: [bigint, bigint] = [1n, 1n];
	const lastYear = Number(asOf.slice(0, 4));
	let index = 0;

	for (let year = Number(relevant[0].date.slice(0, 4)); year <= lastYear; year++) {
		distributions = [];
		split = [1n, 1n];
		for (; index < relevant.length && relevant[index].date <= `${year}-12-31`; index++) {
			apply(relevant[index]);
		}
		if (isFund(taxClass) && year >= FIRST_ADVANCE_YEAR && history.lots.length > 0) {
			const advance = yearAdvance(year);
			history.advances.push(advance);
			if (year < lastYear) {
				history.lots = history.lots.map((lot, i) => ({
					...lot,
					advanceE10: lot.advanceE10 + advance.lots[i].amountE10
				}));
			}
		}
	}
	return history;

	function yearAdvance(year: number): YearAdvance {
		const { startPrice, endPrice, rateBp, splitAdjusted } = pricesOf(year);
		const [next, previous] = splitAdjusted ? [1n, 1n] : split;
		// the same distribution can arrive in several depots – it counts once per unit
		const perUnit = distributions
			.map(({ byDepot }) => [...byDepot.values()].reduce((max, v) => (v > max ? v : max), 0n))
			.reduce((sum, v) => sum + v, 0n);
		const start =
			startPrice === null ? null : divRound(startPrice * previous, PRICE_PER_E10 * next);
		const end = endPrice === null ? null : divRound(endPrice, PRICE_PER_E10);
		const known = start !== null && end !== null;
		const amount = rateBp <= 0 ? 0n : known ? advancePerUnit(start, end, perUnit, rateBp) : null;
		return {
			year,
			perUnitE10: amount,
			distributionsPerUnitE10: perUnit,
			startE10: start,
			endE10: end,
			rateBp,
			lots: history.lots.map((lot) => {
				const twelfths = advanceTwelfths(lot.acquired, year);
				return {
					accountId: lot.accountId,
					acquired: lot.acquired,
					quantity: lot.quantity,
					twelfths,
					amountE10: divRound((amount ?? 0n) * BigInt(twelfths) * lot.quantity, 12n * ONE)
				};
			})
		};
	}

	function apply(trade: TaxTrade): void {
		const units = trade.quantity ?? ZERO_QUANTITY;
		switch (trade.type) {
			case 'buy':
			case 'transfer_in': {
				const moved = trade.transferId ? transit.get(trade.transferId) : undefined;
				const added: Lot[] = moved
					? moved.map((lot) => ({ ...lot, accountId: trade.accountId }))
					: [
							{
								accountId: trade.accountId,
								acquired: trade.date,
								acquiredKnown: trade.type === 'buy',
								quantity: units,
								costCents: cents(trade.amountCents + trade.feesCents),
								advanceE10: 0n
							}
						];
				// keep the oldest purchase first, also after a transfer
				history.lots = [...history.lots, ...added].sort((a, b) =>
					a.acquired < b.acquired ? -1 : a.acquired > b.acquired ? 1 : 0
				);
				return;
			}
			case 'sell':
			case 'transfer_out': {
				const { taken, left } = takeFifo(history.lots, trade.accountId, units);
				history.lots = left;
				if (trade.type === 'sell') {
					const proceeds = cents(trade.amountCents - trade.feesCents);
					history.sales.push(saleOf(taken, trade.accountId, trade.date, proceeds));
				} else if (trade.transferId) transit.set(trade.transferId, taken);
				return;
			}
			case 'fee':
				// a network fee paid in coins: the units leave without proceeds
				if (units > 0n) history.lots = takeFifo(history.lots, trade.accountId, units).left;
				return;
			case 'dividend': {
				const held = history.lots
					.filter((lot) => lot.accountId === trade.accountId)
					.reduce((sum, lot) => sum + lot.quantity, 0n);
				if (held === 0n) return;
				const perUnit = divRound(BigInt(trade.amountCents) * E10_PER_CENT * ONE, held);
				let same = distributions.at(-1);
				if (!same || trade.date > addDays(same.date, SAME_DISTRIBUTION_DAYS)) {
					same = { date: trade.date, byDepot: new Map() };
					distributions.push(same);
				}
				same.byDepot.set(trade.accountId, (same.byDepot.get(trade.accountId) ?? 0n) + perUnit);
				return;
			}
			case 'split': {
				const ratio = parseSplitRatio(trade.splitRatio);
				if (!ratio) return;
				const [next, previous] = [BigInt(ratio[0]), BigInt(ratio[1])];
				history.lots = splitLots(history.lots, trade.accountId, next, previous);
				splitPrices(trade, next, previous);
				return;
			}
			case 'tax':
				return;
		}
	}

	/**
	 * What counts per unit – the first price and the distributions so far, in whatever depot they
	 * arrived – changes only once per day, also when the split is entered for several depots.
	 */
	function splitPrices(trade: TaxTrade, next: bigint, previous: bigint): void {
		const first = relevant.find((t) => t.type === 'split' && t.date === trade.date);
		if (first !== trade) return;
		split = [split[0] * next, split[1] * previous];
		for (const { byDepot } of distributions)
			for (const [depot, own] of byDepot) byDepot.set(depot, divRound(own * previous, next));
	}
}

/** Changes the units of all lots of a depot; the total is rounded once, as in the portfolio. */
function splitLots(lots: readonly Lot[], accountId: string, next: bigint, previous: bigint): Lot[] {
	let before = 0n;
	let after = 0n;
	return lots.map((lot) => {
		if (lot.accountId !== accountId) return lot;
		before += lot.quantity;
		const total = divRound(before * next, previous);
		const own = total - after;
		after = total;
		return { ...lot, quantity: toQuantity(own) };
	});
}

// --- Verkaufsrechner -----------------------------------------------------------------------

export interface PrivateSale {
	/** Gain on units held for more than a year: tax-free. */
	taxFreeCents: Cents;
	/** Gain on units held for up to a year: counts for the personal income tax. */
	withinYearCents: Cents;
}

export interface SalePreview {
	sale: TaxSale;
	/** Gain or loss after Teilfreistellung. */
	taxableGainCents: Cents;
	/** null when the flat tax does not apply (crypto, gold with delivery). */
	tax: AdditionalTax | null;
	privateSale: PrivateSale | null;
	/** What arrives after fees and the estimated tax. */
	netCents: Cents;
}

/**
 * What is left when `quantity` units are sold for `grossCents` – nothing is booked.
 * `context` is the year so far at the bank of the depot.
 */
export function previewSale(input: {
	lots: readonly Lot[];
	accountId: string;
	taxClass: TaxClass;
	date: string;
	quantity: Quantity;
	grossCents: Cents;
	feesCents: Cents;
	context: TaxContext;
}): SalePreview {
	const { taken } = takeFifo(input.lots, input.accountId, input.quantity);
	const proceeds = cents(input.grossCents - input.feesCents);
	const sale = saleOf(taken, input.accountId, input.date, proceeds);
	if (input.taxClass === 'private_sale') {
		return {
			sale,
			taxableGainCents: ZERO_CENTS,
			tax: null,
			privateSale: splitByHoldingPeriod(sale),
			netCents: proceeds
		};
	}
	const taxable = afterExemption(sale.gainCents, input.taxClass);
	const isShare = input.taxClass === 'share';
	const tax = additionalTax(input.context, {
		generalCents: isShare ? ZERO_CENTS : taxable,
		sharesCents: isShare ? taxable : ZERO_CENTS
	});
	return {
		sale,
		taxableGainCents: taxable,
		tax,
		privateSale: null,
		netCents: cents(proceeds - tax.taxCents)
	};
}

/** § 23 Abs. 1 Nr. 2 EStG: taxable when not more than one year lies between purchase and sale. */
export function splitByHoldingPeriod(sale: TaxSale): PrivateSale {
	let units = 0n;
	let proceedsSoFar = 0n;
	let free = 0;
	let within = 0;
	for (const part of sale.parts) {
		units += part.quantity;
		const total = divRound(BigInt(sale.proceedsCents) * units, sale.quantity);
		const gain = Number(total - proceedsSoFar) - part.costCents;
		proceedsSoFar = total;
		if (sale.date > addMonths(part.acquired, 12)) free += gain;
		else within += gain;
	}
	return { taxFreeCents: cents(free), withinYearCents: cents(within) };
}
