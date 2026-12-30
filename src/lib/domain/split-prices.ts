import { divRound, roundPrice, type Price } from '../money/index.ts';
import type { DatedPrice } from './asset-price.ts';

/** A share split: from `date` on, `next` shares replace `previous` old ones. */
export interface Split {
	date: string;
	next: number;
	previous: number;
}

/** Smaller ratios (e.g. bonus shares 11:10) cannot be told apart from a normal price move. */
const MIN_FACTOR = 1.5;

const scale = (price: Price, numerator: number, denominator: number) =>
	roundPrice(divRound(price * BigInt(numerator), BigInt(denominator)));

/**
 * Price sources recalculate their history after a split (a share that cost 400 € then shows as
 * 100 € after 4:1), prices stored earlier are not recalculated. Quantities before the split are
 * the old ones, so every price has to be the one really paid on its day.
 *
 * A split changes the price of a share but not the worth of what one original share has become.
 * That worth moves without jumps. Going back in time, each price is read in the way that fits
 * the next newer one best: as paid on its day, or as recalculated for one or more later splits.
 * A split after the last price cannot be part of any of them. Stored prices are not changed.
 */
export function pricesAsTraded(
	pricesAsc: readonly DatedPrice[],
	splits: readonly Split[]
): DatedPrice[] {
	const last = pricesAsc.findLast((price) => price.close > 0)?.date ?? '';
	const known = splits
		.filter(({ date, next, previous }) => {
			if (date > last) return false;
			const factor = next / previous;
			return factor >= MIN_FACTOR || factor <= 1 / MIN_FACTOR;
		})
		.sort((a, b) => (a.date < b.date ? -1 : 1));
	const result = pricesAsc.map((price) => ({ ...price }));
	let newerWorth: number | null = null;
	for (let i = result.length - 1; i >= 0; i--) {
		const { date, close } = result[i];
		if (close <= 0) continue;
		// splits up to that day are part of its price; later ones may have been calculated in
		const own = known.filter((split) => split.date <= date).length;
		let worth = known
			.slice(0, own)
			.reduce<number>((value, split) => (value * split.next) / split.previous, Number(close));
		let best = { included: own, worth };
		for (let included = own + 1; newerWorth !== null && included <= known.length; included++) {
			const split = known[included - 1];
			worth = (worth * split.next) / split.previous;
			if (Math.abs(Math.log(worth / newerWorth)) < Math.abs(Math.log(best.worth / newerWorth)))
				best = { included, worth };
		}
		newerWorth = best.worth;
		const later = known.slice(own, best.included);
		if (later.length > 0)
			result[i].close = scale(
				close,
				later.reduce((product, split) => product * split.next, 1),
				later.reduce((product, split) => product * split.previous, 1)
			);
	}
	return result;
}

/** A price from `price.date` that still counts on `date`: splits in between divide it. */
export function priceAfterSplits(price: DatedPrice, splits: readonly Split[], date: string): Price {
	return splits
		.filter((split) => price.date < split.date && split.date <= date)
		.reduce<Price>((value, split) => scale(value, split.previous, split.next), price.close);
}
