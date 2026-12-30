import { toIsoDate } from '#lib/dates.ts';
import { nextAmountChange } from '#lib/domain/amount-changes.ts';
import { INTERVAL_LABELS } from '#lib/domain/recurring.ts';
import { getDb } from '#lib/server/db.ts';
import { listAccounts } from '#lib/server/services/accounts.ts';
import { listPendingPlans, listSavingsPlans } from '#lib/server/services/savings-plans.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const today = toIsoDate();
	const accounts = listAccounts(db, { includeArchived: true });
	const name = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? null;
	return {
		ok: url.searchParams.has('ok'),
		pendingCount: listPendingPlans(db).length,
		plans: listSavingsPlans(db, today).map(({ plan, securityName }) => ({
			id: plan.id,
			securityName,
			amountCents: plan.amountCents,
			planned: plan.active ? nextAmountChange(plan.amounts, today) : null,
			intervalLabel: INTERVAL_LABELS[plan.interval],
			nextDueDate: plan.nextDueDate,
			active: plan.active,
			depotName: name(plan.accountId) ?? '?',
			fundingName: name(plan.fundingAccountId)
		}))
	};
};
