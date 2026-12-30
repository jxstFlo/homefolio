// How much money is there on a given day? The balance at the end of each day, in the past from
// the bookings, in the future with everything that is planned (standing orders, plans, cards).
import { addDays } from '../dates.ts';
import type { AccountType } from '../db/schema.ts';
import { cents, type Cents } from '../money/index.ts';
import { t } from '#lib/i18n/bookings/index.ts';

/** Accounts with money for everyday life. A card counts too: what is open on it is already spent. */
const SPENDABLE: readonly AccountType[] = ['checking', 'savings', 'cash', 'credit_card'];

/** Counts towards the sum over all accounts (no depot, fixed deposit, asset or loan). */
export function isSpendable(account: { type: AccountType; includeInNetWorth: boolean }): boolean {
	return account.includeInNetWorth && SPENDABLE.includes(account.type);
}

/** The word next to the amount on the page of one account; null = the account shows none. */
export function balanceWord(type: AccountType): string | null {
	if (type === 'credit_card' || type === 'fixed_deposit') return t.balance;
	return SPENDABLE.includes(type) ? t.available : null;
}

/** Money that comes to or leaves one account on a day (signed). */
export interface Move {
	accountId: string;
	date: string;
	amountCents: Cents;
}

/** The sum of all moves up to and including each of the given days. */
export function totalsOn(moves: readonly Move[], days: readonly string[]): Map<string, Cents> {
	const sorted = [...moves].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
	const result = new Map<string, Cents>();
	let total = 0;
	let index = 0;
	for (const day of [...new Set(days)].sort()) {
		while (index < sorted.length && sorted[index].date <= day) total += sorted[index++].amountCents;
		result.set(day, cents(total));
	}
	return result;
}

export interface PlannedEntry {
	type: 'expense' | 'income' | 'transfer';
	accountId: string;
	/** Target account of a transfer; null when the money goes into a depot purchase. */
	toAccountId: string | null;
	date: string;
	/** Always positive; the type decides the direction. */
	amountCents: Cents;
}

/** What a planned booking does to the accounts: a transfer moves money between two of them. */
export function movesOf(entry: PlannedEntry): Move[] {
	const { accountId, toAccountId, date, amountCents } = entry;
	const out = entry.type !== 'income';
	const moves: Move[] = [{ accountId, date, amountCents: cents(out ? -amountCents : amountCents) }];
	if (entry.type === 'transfer' && toAccountId)
		moves.push({ accountId: toAccountId, date, amountCents });
	return moves;
}

/**
 * Credit card: on each settlement day the amount that is open at the end of the day before is
 * moved from the funding account to the card. Returns these transfers, given everything else
 * that happens on the card.
 */
export function cardSettlements(
	card: { id: string; fundingAccountId: string; dates: readonly string[] },
	cardMoves: readonly Move[]
): PlannedEntry[] {
	const open = totalsOn(
		cardMoves,
		card.dates.map((date) => addDays(date, -1))
	);
	const result: PlannedEntry[] = [];
	let settled = 0;
	for (const date of card.dates) {
		const balance = open.get(addDays(date, -1))! + settled;
		if (balance >= 0) continue;
		result.push({
			type: 'transfer',
			accountId: card.fundingAccountId,
			toAccountId: card.id,
			date,
			amountCents: cents(-balance)
		});
		settled -= balance;
	}
	return result;
}

/** Planned bookings are shown for the next month … */
export const OUTLOOK_DAYS = 30;
/** … or up to the last booking the user entered for a later day, but never further than a year. */
export const MAX_OUTLOOK_DAYS = 366;

export function outlookEnd(today: string, lastBooked: string | null): string {
	const usual = addDays(today, OUTLOOK_DAYS);
	const latest = addDays(today, MAX_OUTLOOK_DAYS);
	if (lastBooked === null || lastBooked <= usual) return usual;
	return lastBooked < latest ? lastBooked : latest;
}
