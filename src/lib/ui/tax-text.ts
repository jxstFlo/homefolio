import { t } from '#lib/i18n/taxes/index.ts';
import { cents, formatCents, type Cents } from '#lib/money/index.ts';

interface DepotTax {
	amountCents: Cents;
	taxCents: Cents;
	settlement: { name: string; balanceCents: Cents } | null;
}

/**
 * One line about a depot: is there enough money for the tax on the Vorabpauschale? Once it has
 * been collected (`open` = false) today's balance says nothing about it any more.
 */
export function depotStatus(
	{ amountCents, taxCents, settlement }: DepotTax,
	open = true
): string | undefined {
	if (amountCents === 0) return t.depot.none;
	if (taxCents === 0) return t.depot.covered;
	if (!open) return undefined;
	if (!settlement) return t.depot.keepReady;
	const short = cents(Math.max(taxCents - settlement.balanceCents, 0));
	return short > 0
		? t.depot.short(settlement.name, formatCents(short))
		: t.depot.enough(settlement.name);
}
