import type { Db } from '#lib/db/client.ts';
import { toIsoDate } from '#lib/dates.ts';
import { yahooAdapter } from '#lib/prices/yahoo.ts';
import { fetchAllPrices, fetchFxRates } from '#lib/server/services/price-fetch.ts';
import { getSetting } from '#lib/server/settings.ts';
import { t } from '#lib/i18n/prices/index.ts';

export async function pricesJob(db: Db): Promise<string> {
	if (!getSetting(db, 'price_fetch_enabled')) return t.fetchOff;
	return fetchAllPrices(db, yahooAdapter(), toIsoDate());
}

export async function fxJob(db: Db): Promise<string> {
	if (!getSetting(db, 'price_fetch_enabled')) return t.fetchOff;
	return fetchFxRates(db);
}
