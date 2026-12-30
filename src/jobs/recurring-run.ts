import type { Db } from '#lib/db/client.ts';
import { toIsoDate } from '#lib/dates.ts';
import { runAccountAutomation } from '#lib/server/services/account-automation.ts';
import { runRecurring } from '#lib/server/services/recurring.ts';
import { runSavingsPlans } from '#lib/server/services/savings-plans.ts';
import { getSetting } from '#lib/server/settings.ts';
import { t } from '#lib/i18n/jobs/index.ts';

/** Books due standing orders and executes due savings plans (or notes them for confirmation). */
export function recurringJob(db: Db, today: string = toIsoDate()): string {
	const autoBook = getSetting(db, 'recurring_auto_book');
	const result = runRecurring(db, today, autoBook);
	const plans = runSavingsPlans(db, today, autoBook);
	const accounts = runAccountAutomation(db, today);
	const errors = [...result.errors, ...plans.errors, ...accounts.errors];
	if (errors.length > 0) throw new Error(errors.join(' · '));
	const summary = `${t.booked(result.booked)}, ${t.noted(result.pending + plans.pending)}`;
	const extras = [
		plans.executed > 0 ? t.plansExecuted(plans.executed) : null,
		accounts.settlements > 0 ? t.cardsSettled(accounts.settlements) : null,
		accounts.interestPayouts > 0 ? t.interestBooked(accounts.interestPayouts) : null
	].filter(Boolean);
	return [summary, ...extras].join(', ');
}
