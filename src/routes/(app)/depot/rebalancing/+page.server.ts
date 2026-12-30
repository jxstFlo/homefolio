import { diffDays, toIsoDate } from '#lib/dates.ts';
import { getDb } from '#lib/server/db.ts';
import { listRebalancingItems } from '#lib/server/services/rebalancing.ts';
import { getSetting } from '#lib/server/settings.ts';
import type { PageServerLoad } from './$types';

/** A price older than this is mentioned (weekends and holidays are normal). */
const OLD_PRICE_DAYS = 7;

export const load: PageServerLoad = () => {
	const db = getDb();
	const today = toIsoDate();
	const { toleranceBp, minOrderCents, wholeUnits } = getSetting(db, 'rebalancing');
	const items = listRebalancingItems(db);
	return {
		toleranceBp,
		minOrderCents,
		wholeUnits,
		hasSecurities: items.length > 0,
		items: items.filter((item) => item.goalBp !== null),
		/** Held, but without a goal: left out of the calculation. */
		others: items.filter((item) => item.goalBp === null && item.quantity > 0n),
		oldPrices: items
			.filter((item) => item.goalBp !== null && item.quantity > 0n && item.priceDate !== null)
			.filter((item) => diffDays(item.priceDate!, today) > OLD_PRICE_DAYS)
			.map((item) => ({ name: item.name, date: item.priceDate! }))
	};
};
