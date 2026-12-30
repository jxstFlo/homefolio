import type { Db } from '#lib/db/client.ts';
import type { SecurityKind } from '#lib/db/schema.ts';
import { FULL_BP, type PlanItem } from '#lib/domain/rebalancing.ts';
import {
	cents,
	CRYPTO_DECIMALS,
	formatPercentBp,
	quantity,
	ZERO_QUANTITY,
	type Cents
} from '#lib/money/index.ts';
import { getSetting, setSetting, type RebalancingSettings } from '../settings.ts';
import { listAccounts } from './accounts.ts';
import {
	HOLDING_TYPES,
	latestEurPrice,
	listPositions,
	listSecurities,
	PortfolioError
} from './portfolio.ts';
import { t } from '#lib/i18n/rebalancing/index.ts';

export interface RebalancingItem extends PlanItem {
	name: string;
	kind: SecurityKind;
	priceDate: string | null;
	/** null = no goal, the security is left out of the calculation. */
	goalBp: number | null;
}

/**
 * Every security with what is held of it – the same ETF in two depots counts once – and its
 * goal. Held securities first (largest first), then the others by name.
 */
export function listRebalancingItems(db: Db): RebalancingItem[] {
	const settings = getSetting(db, 'rebalancing');
	const goals = new Map(settings.targets.map((goal) => [goal.securityId, goal.targetBp]));
	const depots = new Set(
		listAccounts(db, { includeArchived: true })
			.filter((account) => HOLDING_TYPES.includes(account.type))
			.map((account) => account.id)
	);
	const held = new Map<string, { quantity: bigint; value: number }>();
	for (const position of listPositions(db)) {
		if (position.quantity <= 0n || !depots.has(position.accountId)) continue;
		const sum = held.get(position.securityId) ?? { quantity: 0n, value: 0 };
		held.set(position.securityId, {
			quantity: sum.quantity + position.quantity,
			value: sum.value + position.valueCents
		});
	}
	return listSecurities(db)
		.map((security): RebalancingItem => {
			const price = latestEurPrice(db, security);
			const own = held.get(security.id);
			const goalBp = goals.get(security.id) ?? null;
			const whole = settings.wholeUnits && security.kind !== 'crypto';
			return {
				id: security.id,
				name: security.name,
				kind: security.kind,
				goalBp,
				targetBp: goalBp ?? 0,
				quantity: own ? quantity(own.quantity) : ZERO_QUANTITY,
				price: price?.price ?? null,
				priceDate: price?.date ?? null,
				// 8 decimals are plenty for a suggestion, also for Ether with its 18
				decimals: whole ? 0 : Math.min(security.quantityDecimals, CRYPTO_DECIMALS),
				valueCents: cents(own?.value ?? 0)
			};
		})
		.sort((a, b) => b.valueCents - a.valueCents || a.name.localeCompare(b.name, 'de'));
}

export interface RebalancingInput {
	targets: { securityId: string; targetBp: number }[];
	toleranceBp: number;
	minOrderCents: Cents;
	wholeUnits: boolean;
}

/** Saves the goals. They must add up to exactly 100 % – no goals at all removes them. */
export function saveRebalancing(db: Db, input: RebalancingInput): void {
	const known = new Set(listSecurities(db).map((security) => security.id));
	const targets = input.targets.filter((goal) => known.has(goal.securityId));
	const sum = targets.reduce((total, goal) => total + goal.targetBp, 0);
	if (targets.length > 0 && sum !== FULL_BP) {
		const difference = formatPercentBp(Math.abs(FULL_BP - sum));
		throw new PortfolioError({
			_form: (sum < FULL_BP ? t.sumMissing : t.sumTooMuch)(formatPercentBp(sum), difference)
		});
	}
	setSetting(db, 'rebalancing', { ...input, targets } satisfies RebalancingSettings);
}
