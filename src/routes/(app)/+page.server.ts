import { groupByBank } from '#lib/domain/accounts.ts';
import { homeBudgets, homeSections } from '#lib/domain/home-layout.ts';
import { addDays, formatMonth, monthOf, toIsoDate } from '#lib/dates.ts';
import { cents } from '#lib/money/index.ts';
import { getDb } from '#lib/server/db.ts';
import { listAccounts } from '#lib/server/services/accounts.ts';
import { netWorthHistory } from '#lib/server/services/changes.ts';
import { budgetOverview, budgetTotals } from '#lib/server/services/budgets.ts';
import { endingSoon } from '#lib/server/services/interest.ts';
import { accountValues } from '#lib/server/services/networth.ts';
import { listPending } from '#lib/server/services/pending.ts';
import { listOpenWalletPayments } from '#lib/server/services/wallet-payments.ts';
import { listRecurring, upcomingRecurring } from '#lib/server/services/recurring.ts';
import { monthOverview } from '#lib/server/services/reports.ts';
import { listTransactions } from '#lib/server/services/transactions.ts';
import { depotSummary } from '#lib/server/services/depot-summary.ts';
import { advanceDue } from '#lib/server/services/tax-reminder.ts';
import { getSetting } from '#lib/server/settings.ts';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { t } from '#lib/i18n/home/index.ts';

export const load: PageServerLoad = ({ isDataRequest }) => {
	const db = getDb();
	// Opening the app (a full page load of "/") starts on the chosen screen. Tapping
	// "Übersicht" inside the app is a data request and stays here.
	if (!isDataRequest) {
		const start = getSetting(db, 'start_tab');
		if (start !== '/') redirect(303, start);
	}
	const today = toIsoDate();
	const month = monthOf(today);
	const accounts = listAccounts(db, { includeArchived: true });
	const values = accountValues(db);
	const { netWorthCents } = groupByBank(
		[],
		accounts.map((account) => ({
			id: account.id,
			bankId: account.bankId,
			includeInNetWorth: account.includeInNetWorth,
			valueCents: values.get(account.id) ?? cents(0)
		}))
	);

	const { points: history, outside } = netWorthHistory(db, today);

	const allBudgets = budgetOverview(db, month, today);
	const budgets = homeBudgets(allBudgets, getSetting(db, 'home_budgets'));
	const cancelSoon = listRecurring(db)
		.filter(
			(item) =>
				item.active &&
				item.isSubscription &&
				item.cancelByDate !== null &&
				item.cancelByDate >= today &&
				item.cancelByDate <= addDays(today, 30)
		)
		.map((item) => ({
			kind: 'cancel' as const,
			id: item.id,
			title: t.cancel(item.name),
			date: item.cancelByDate!
		}));
	const due = upcomingRecurring(db, addDays(today, 7)).map((item) => ({
		kind: 'due' as const,
		id: item.id,
		title: item.name,
		date: item.nextDueDate,
		type: item.type,
		amountCents: item.amountCents
	}));

	const advance = advanceDue(db, today);

	return {
		today,
		hasAccounts: accounts.length > 0,
		netWorthCents,
		history,
		/** New accounts and money from outside: no gain in the line below the big number. */
		outside,
		/** „Dezember“ – the year is clear on this page. */
		monthName: formatMonth(month).split(' ')[0],
		expenseCents: monthOverview(db, month).expenseCents,
		sections: homeSections(getSetting(db, 'home_layout')),
		hasBudgets: allBudgets.length > 0,
		budgets,
		/** What is left in the budgets shown here. */
		budgetsLeftCents: budgetTotals(budgets).remainingCents,
		depot: depotSummary(db),
		/** Due in the next 7 days; to cancel, ending (Aktionszins, Festgeld) or tax in the next 30. */
		upcoming: [...due, ...cancelSoon, ...endingSoon(db, today, 30), ...advance].sort((a, b) =>
			a.date.localeCompare(b.date)
		),
		pendingCount: listPending(db).length,
		walletCount: listOpenWalletPayments(db).length,
		// later days belong to the bookings to come
		recent: listTransactions(db, { to: today }, 3).rows
	};
};
