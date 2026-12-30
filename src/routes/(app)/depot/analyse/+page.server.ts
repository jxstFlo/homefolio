import { toIsoDate } from '#lib/dates.ts';
import { HISTORY_RANGES } from '#lib/domain/networth.ts';
import { getDb } from '#lib/server/db.ts';
import { depotAllocation, depotIncome, depotPerformance } from '#lib/server/services/analysis.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const today = toIsoDate();
	const range = HISTORY_RANGES.find((r) => r === url.searchParams.get('zeitraum')) ?? 'Max';
	return {
		range,
		ranges: HISTORY_RANGES,
		performance: depotPerformance(db, range, today),
		allocation: depotAllocation(db),
		income: depotIncome(db, today)
	};
};
