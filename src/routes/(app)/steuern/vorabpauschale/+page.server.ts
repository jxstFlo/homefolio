import { toIsoDate } from '#lib/dates.ts';
import { getDb } from '#lib/server/db.ts';
import { readTaxSettings } from '#lib/server/services/tax-settings.ts';
import { advancePreview, advanceYear, loadTaxData } from '#lib/server/services/tax.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const today = toIsoDate();
	const tax = loadTaxData(db, readTaxSettings(db), today);
	const lastYear = Number(today.slice(0, 4));
	const firstYear = Math.min(
		lastYear,
		...tax.securities.flatMap((item) => item.history.advances.map((advance) => advance.year))
	);
	const asked = Number(url.searchParams.get('jahr') ?? advanceYear(today));
	const year = Number.isInteger(asked)
		? Math.min(Math.max(asked, firstYear), lastYear)
		: advanceYear(today);
	return {
		firstYear,
		lastYear,
		churchRate: tax.settings.churchRate,
		/** Banks collect the tax during January; afterwards the balance does not matter. */
		open: today <= `${year + 1}-01-31`,
		preview: advancePreview(db, tax, year)
	};
};
