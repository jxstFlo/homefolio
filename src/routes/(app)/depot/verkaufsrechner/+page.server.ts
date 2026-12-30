import { toIsoDate } from '#lib/dates.ts';
import { getDb } from '#lib/server/db.ts';
import { readTaxSettings } from '#lib/server/services/tax-settings.ts';
import { loadTaxData, sellablePositions } from '#lib/server/services/tax.ts';
import type { PageServerLoad } from './$types';

/** Only reads: the calculator works in the browser and books nothing. */
export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const today = toIsoDate();
	return {
		today,
		wanted: url.searchParams.get('wertpapier'),
		positions: sellablePositions(db, loadTaxData(db, readTaxSettings(db), today))
	};
};
