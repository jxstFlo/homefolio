import type { Db } from '#lib/db/client.ts';
import type { Cents } from '#lib/money/index.ts';
import { listPendingRecurring, resolvePendingRecurring } from './recurring.ts';
import { listPendingPlans, resolvePendingPlan } from './savings-plans.ts';
import { t } from '#lib/i18n/bookings/index.ts';

export interface PendingItem {
	id: string;
	dueDate: string;
	name: string;
	type: 'expense' | 'income' | 'transfer';
	amountCents: Cents;
}

/** Everything that waits for confirmation: standing orders and savings plan executions. */
export function listPending(db: Db): PendingItem[] {
	return [
		...listPendingRecurring(db),
		...listPendingPlans(db).map((plan) => ({
			id: plan.id,
			dueDate: plan.dueDate,
			name: t.savingsPlanOf(plan.securityName),
			type: 'transfer' as const,
			amountCents: plan.amountCents
		}))
	].sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
}

export function resolvePending(db: Db, id: string, book: boolean): void {
	if (!resolvePendingPlan(db, id, book)) resolvePendingRecurring(db, id, book);
}
