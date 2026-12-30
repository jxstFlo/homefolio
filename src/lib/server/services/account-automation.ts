import { and, eq, isNotNull, isNull, lte } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { accounts } from '#lib/db/schema.ts';
import { addDays } from '#lib/dates.ts';
import { dueDates, firstDueDate } from '#lib/domain/recurring.ts';
import { cents } from '#lib/money/index.ts';
import { cashBalances, getAccount } from './accounts.ts';
import { runInterest, syncInterest } from './interest.ts';
import { createTransaction } from './transactions.ts';
import { t } from '#lib/i18n/accounts/index.ts';
import { t as bookingsTexts } from '#lib/i18n/bookings/index.ts';

export interface AutomationInput {
	/** Credit cards: day of the month (1–31) on which the open amount is debited; null = off. */
	settlementDay: number | null;
	settlementAccountId: string | null;
}

/**
 * Stores the automatic settlement of a credit card. Settings that do not fit the account type
 * are cleared; interest only runs on Tagesgeld and Festgeld (rates: see interest.ts).
 */
export function configureAutomation(
	db: Db,
	accountId: string,
	input: AutomationInput,
	today: string
): void {
	const account = getAccount(db, accountId);
	if (!account) return;

	const isCard = account.type === 'credit_card';
	const settlementOn = isCard && input.settlementDay !== null && input.settlementAccountId !== null;
	const scheduleChanged =
		account.settlementDay !== input.settlementDay || account.nextSettlementDate === null;

	db.update(accounts)
		.set({
			settlementDay: settlementOn ? input.settlementDay : null,
			settlementAccountId: settlementOn ? input.settlementAccountId : null,
			nextSettlementDate: settlementOn
				? scheduleChanged
					? firstDueDate('monthly', today, input.settlementDay)
					: account.nextSettlementDate
				: null
		})
		.where(eq(accounts.id, accountId))
		.run();
	syncInterest(db, accountId, today);
}

export interface AutomationResult {
	settlements: number;
	interestPayouts: number;
	errors: string[];
}

/**
 * Credit cards: on the settlement day the amount that was open at the end of the day before
 * is moved from the chosen account to the card. Missed days are caught up one by one.
 */
function runCardSettlements(db: Db, today: string, result: AutomationResult): void {
	const cards = db
		.select()
		.from(accounts)
		.where(
			and(
				isNull(accounts.deletedAt),
				isNull(accounts.archivedAt),
				isNotNull(accounts.settlementDay),
				lte(accounts.nextSettlementDate, today)
			)
		)
		.all();
	for (const card of cards) {
		const funding = card.settlementAccountId ? getAccount(db, card.settlementAccountId) : undefined;
		if (!funding) {
			result.errors.push(t.settlementAccountGone(card.name));
			continue;
		}
		const schedule = dueDates(
			{
				interval: 'monthly',
				dayOfMonth: card.settlementDay,
				nextDueDate: card.nextSettlementDate!,
				endDate: null
			},
			today
		);
		for (const date of schedule.dates) {
			const open = cashBalances(db, addDays(date, -1)).get(card.id) ?? cents(0);
			if (open < 0) {
				createTransaction(db, {
					type: 'transfer',
					accountId: funding.id,
					toAccountId: card.id,
					date,
					amountCents: cents(-open),
					payee: bookingsTexts.cardSettlement(card.name),
					source: 'recurring'
				});
				result.settlements++;
			}
		}
		db.update(accounts)
			.set({ nextSettlementDate: schedule.nextDueDate })
			.where(eq(accounts.id, card.id))
			.run();
	}
}

/** Runs everything accounts do on their own. Safe to call any number of times. */
export function runAccountAutomation(db: Db, today: string): AutomationResult {
	const result: AutomationResult = { settlements: 0, interestPayouts: 0, errors: [] };
	runCardSettlements(db, today, result);
	result.interestPayouts = runInterest(db, today);
	return result;
}
