/**
 * Fund providers whose published holdings the app can load (only with the setting switched on).
 *
 * Which providers offer a holdings file that can be found from the ISIN alone (iShares and
 * Xtrackers checked against the live sites on 2026-12-24):
 * - iShares: CSV per fund number; the number comes from the public product list.
 * - Xtrackers: Excel export, address contains the ISIN.
 * - Vanguard, Amundi, SPDR: holdings only through an internal fund number, the exchange
 *   ticker or a page script – not from the ISIN alone. Not supported; their ETFs use the
 *   bundled index data (or your own entries).
 */
import { isharesAdapter } from './ishares.ts';
import type { FundDataAdapter } from './types.ts';
import { xtrackersAdapter } from './xtrackers.ts';

export const FUND_DATA_ADAPTERS: FundDataAdapter[] = [isharesAdapter, xtrackersAdapter];

export function adapterFor(
	fund: { isin: string; name: string },
	adapters: readonly FundDataAdapter[] = FUND_DATA_ADAPTERS
): FundDataAdapter | undefined {
	return adapters.find((adapter) => adapter.supports(fund));
}

export type { FundDataAdapter } from './types.ts';
