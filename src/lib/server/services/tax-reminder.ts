import { addDays } from '#lib/dates.ts';
import type { Db } from '#lib/db/client.ts';
import { advanceInflowDate } from '#lib/domain/tax-rules.ts';
import type { Cents } from '#lib/money/index.ts';
import { readTaxSettings } from './tax-settings.ts';
import { advancePreview, advanceYear, loadTaxData } from './tax.ts';

export interface AdvanceReminder {
	kind: 'advance';
	id: string;
	date: string;
	year: number;
	taxCents: Cents;
}

/**
 * Tax on the Vorabpauschale for "Demnächst": from 30 days before it is due. The estimate is
 * only worked out in these weeks, so the start page stays fast for the rest of the year.
 */
export function advanceDue(db: Db, today: string): AdvanceReminder[] {
	const year = advanceYear(today);
	const date = advanceInflowDate(year);
	if (date < today || date > addDays(today, 30)) return [];
	const { taxCents } = advancePreview(db, loadTaxData(db, readTaxSettings(db), today), year);
	return taxCents > 0 ? [{ kind: 'advance', id: String(year), date, year, taxCents }] : [];
}
