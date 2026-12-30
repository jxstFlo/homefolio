import type { Db } from '#lib/db/client.ts';
import type { Cents } from '#lib/money/index.ts';
import { depotTotals } from './portfolio.ts';

export interface DepotSummary {
	valueCents: Cents;
	gainCents: Cents;
	/** Gain relative to the money invested, in basis points. */
	gainBp: number | null;
}

/** Total value and gain of all depots for the dashboard tile; null while nothing is held. */
export function depotSummary(db: Db): DepotSummary | null {
	const totals = depotTotals(db);
	if (totals.openPositions === 0) return null;
	return { valueCents: totals.valueCents, gainCents: totals.gainCents, gainBp: totals.gainBp };
}
