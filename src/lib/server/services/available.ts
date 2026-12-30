// The grey amount next to each day in "Buchungen" and on the page of an account, and the planned
// bookings above today. The calculation is in src/lib/domain/available.ts.
import { and, asc, eq, isNotNull, isNull, max } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { accounts, pendingBookings, recurring, trades, transactions } from '#lib/db/schema.ts';
import { addDays } from '#lib/dates.ts';
import { amountOn } from '#lib/domain/amount-changes.ts';
import {
	balanceWord,
	cardSettlements,
	isSpendable,
	movesOf,
	outlookEnd,
	totalsOn,
	type Move,
	type PlannedEntry
} from '#lib/domain/available.ts';
import { dueDates } from '#lib/domain/recurring.ts';
import { groupByDay } from '#lib/domain/transactions.ts';
import { cents, type Cents } from '#lib/money/index.ts';
import { getAccount, listAccounts, type Account } from './accounts.ts';
import { listCategories } from './categories.ts';
import { listRecurring } from './recurring.ts';
import { listSavingsPlans, purchaseFromJson } from './savings-plans.ts';
import { listTransactions, type TransactionInput, type TransactionRow } from './transactions.ts';
import { t } from '#lib/i18n/bookings/index.ts';

/** Bookings for later days are listed completely; nobody enters more than this by hand. */
const MAX_FUTURE_BOOKINGS = 1000;

interface Planned extends PlannedEntry {
	key: string;
	name: string;
	categoryId: string | null;
	/** The standing order, savings plan or card behind it. */
	href: string;
}

// --- Balances -------------------------------------------------------------------

/** Opening balances and bookings of these accounts, one sum per account and day. */
function bookedMoves(db: Db, own: readonly Account[]): Move[] {
	if (own.length === 0) return [];
	const rows = db.$client
		.prepare(
			`SELECT account_id AS accountId, date, sum(amount_cents) AS amountCents FROM transactions
			 WHERE deleted_at IS NULL AND account_id IN (${own.map(() => '?').join(', ')})
			 GROUP BY account_id, date`
		)
		.all(...own.map((account) => account.id)) as Move[];
	return [
		...own.map((account) => ({
			accountId: account.id,
			date: account.openingDate,
			amountCents: account.openingBalanceCents
		})),
		...rows
	];
}

/** The accounts whose money is added up, and the word next to it. Null = no amount is shown. */
function scopeOf(db: Db, accountId: string | null) {
	if (accountId === null) {
		const own = listAccounts(db, { includeArchived: true }).filter(isSpendable);
		return own.length > 0 ? { own, word: t.available } : null;
	}
	const account = getAccount(db, accountId);
	const word = account && balanceWord(account.type);
	return account && word ? { own: [account], word } : null;
}

// --- What is planned ------------------------------------------------------------

const runKey = (id: string, date: string) => `${id}|${date}`;

/** Runs that exist already (also deleted ones): the app never books them a second time. */
function handledRuns(db: Db): Set<string> {
	const orders = db
		.select({ id: transactions.recurringId, date: transactions.date })
		.from(transactions)
		.where(isNotNull(transactions.recurringId))
		.all();
	const purchases = db
		.select({ id: trades.savingsPlanId, date: trades.date })
		.from(trades)
		.where(isNotNull(trades.savingsPlanId))
		.all();
	return new Set([...orders, ...purchases].map((run) => runKey(run.id!, run.date)));
}

/** Noted bookings that still wait for "Buchen" or "Überspringen". */
function waiting(db: Db): Planned[] {
	const orders = new Map(
		db
			.select({ id: recurring.id, name: recurring.name })
			.from(recurring)
			.all()
			.map((order) => [order.id, order.name])
	);
	const plans = new Map(
		listSavingsPlans(db).map(({ plan, securityName }) => [plan.id, securityName])
	);
	const result: Planned[] = [];
	const rows = db.select().from(pendingBookings).orderBy(asc(pendingBookings.dueDate)).all();
	for (const { id, dueDate, recurringId, savingsPlanId, payload } of rows) {
		const base = { key: id, date: dueDate, href: '/dauerauftraege' };
		if (recurringId) {
			const input = JSON.parse(payload) as TransactionInput;
			result.push({
				...base,
				name: input.payee ?? orders.get(recurringId) ?? '',
				type: input.type,
				accountId: input.accountId,
				toAccountId: input.toAccountId ?? null,
				amountCents: input.amountCents,
				categoryId: input.categoryId ?? null
			});
		} else if (savingsPlanId) {
			const purchase = purchaseFromJson(payload);
			if (!purchase.cashAccountId || !purchase.amountCents) continue;
			result.push({
				...base,
				name: t.savingsPlanOf(plans.get(savingsPlanId) ?? '').trim(),
				type: 'transfer',
				accountId: purchase.cashAccountId,
				toAccountId: null,
				amountCents: purchase.amountCents,
				categoryId: null
			});
		}
	}
	return result;
}

/** Runs of standing orders and savings plans up to `until`, each with the amount of its day. */
function scheduled(db: Db, today: string, until: string): Planned[] {
	const handled = handledRuns(db);
	const result: Planned[] = [];
	for (const order of listRecurring(db, today)) {
		if (!order.active) continue;
		for (const date of dueDates(order, until).dates) {
			if (handled.has(runKey(order.id, date))) continue;
			result.push({
				key: runKey(order.id, date),
				name: order.payee ?? order.name,
				type: order.type,
				accountId: order.accountId,
				toAccountId: order.toAccountId,
				date,
				amountCents: amountOn(order.amounts, date),
				categoryId: order.categoryId,
				href: `/dauerauftraege/${order.id}`
			});
		}
	}
	for (const { plan, securityName } of listSavingsPlans(db, today)) {
		// without an account to pay from, a purchase changes no balance
		if (!plan.active || !plan.fundingAccountId) continue;
		for (const date of dueDates(plan, until).dates) {
			if (handled.has(runKey(plan.id, date))) continue;
			result.push({
				key: runKey(plan.id, date),
				name: t.savingsPlanOf(securityName),
				type: 'transfer',
				accountId: plan.fundingAccountId,
				toAccountId: null,
				date,
				amountCents: amountOn(plan.amounts, date),
				categoryId: null,
				href: `/depot/sparplaene/${plan.id}`
			});
		}
	}
	return result;
}

/** What the cards will debit, given everything else that is booked or planned on them. */
function settlements(db: Db, others: readonly Planned[], today: string, until: string): Planned[] {
	const cards = db
		.select()
		.from(accounts)
		.where(
			and(
				isNull(accounts.deletedAt),
				isNull(accounts.archivedAt),
				isNotNull(accounts.settlementDay),
				isNotNull(accounts.nextSettlementDate)
			)
		)
		.all();
	return cards.flatMap((card) => {
		if (!card.settlementAccountId || !getAccount(db, card.settlementAccountId)) return [];
		const { dates } = dueDates(
			{
				interval: 'monthly',
				dayOfMonth: card.settlementDay,
				nextDueDate: card.nextSettlementDate!,
				endDate: null
			},
			until
		);
		const moves = [
			...bookedMoves(db, [card]),
			...others.flatMap((entry) => movesOf(entry)).filter((move) => move.accountId === card.id)
		];
		return cardSettlements(
			{ id: card.id, fundingAccountId: card.settlementAccountId, dates },
			moves
		).map((entry) => ({
			...entry,
			key: runKey(card.id, entry.date),
			name: t.cardSettlement(card.name),
			categoryId: null,
			href: `/konten/${card.id}`
		}));
	});
}

// --- For the pages ----------------------------------------------------------------

export interface PlannedRow {
	key: string;
	/** Day it is due. */
	date: string;
	name: string;
	type: 'expense' | 'income' | 'transfer';
	/** Signed as seen from the list, like a booking. */
	amountCents: Cents;
	accountName: string;
	counterAccountName: string | null;
	categoryName: string | null;
	categoryColor: string | null;
	categoryIcon: string | null;
	href: string;
}

export interface UpcomingGroup {
	/** Null: due already, but not booked yet. */
	date: string | null;
	/** Income minus expenses, booked and planned. */
	sumCents: Cents;
	/** Money at the end of the day; null when no amount is shown. */
	availableCents: Cents | null;
	booked: TransactionRow[];
	planned: PlannedRow[];
}

export interface DayAmounts {
	/** Word next to the amount: "available", or "balance" for a card or a fixed deposit. */
	word: string | null;
	/** End-of-day amount of each requested day up to today. */
	availableOn: Record<string, Cents>;
}

/**
 * Money at the end of each of these past days: of one account, or of all accounts for everyday
 * life together. Always counts every booking, no matter how the list is filtered.
 */
export function availableOnDays(
	db: Db,
	accountId: string | null,
	days: readonly string[]
): DayAmounts {
	const scope = scopeOf(db, accountId);
	if (!scope) return { word: null, availableOn: {} };
	return {
		word: scope.word,
		availableOn: Object.fromEntries(totalsOn(bookedMoves(db, scope.own), days))
	};
}

/**
 * Everything after today, the furthest day first: bookings the user entered for a later day plus
 * planned runs of standing orders, savings plans and card settlements. What is overdue
 * (waits for confirmation) comes last, right above today, and counts from tomorrow on.
 */
export function upcomingDays(db: Db, accountId: string | null, today: string): UpcomingGroup[] {
	const tomorrow = addDays(today, 1);
	const lastBooked =
		db
			.select({ date: max(transactions.date) })
			.from(transactions)
			.where(
				and(
					isNull(transactions.deletedAt),
					accountId ? eq(transactions.accountId, accountId) : undefined
				)
			)
			.get()?.date ?? null;
	const until = outlookEnd(today, lastBooked);

	const orders = [...waiting(db), ...scheduled(db, today, until)];
	const all = [...orders, ...settlements(db, orders, today, until)];
	const effectiveDate = (entry: Planned) => (entry.date <= today ? tomorrow : entry.date);

	const scope = scopeOf(db, accountId);
	const ownIds = new Set(scope?.own.map((account) => account.id));
	const booked = scope ? bookedMoves(db, scope.own) : [];
	const plannedMoves = (entries: Planned[]) =>
		entries
			.flatMap((entry) => movesOf({ ...entry, date: effectiveDate(entry) }))
			.filter((move) => ownIds.has(move.accountId));

	const names = new Map(
		listAccounts(db, { includeArchived: true }).map((account) => [account.id, account.name])
	);
	const categories = new Map(
		listCategories(db, { includeArchived: true }).map((category) => [category.id, category])
	);
	const toRow = (entry: Planned): PlannedRow => {
		const incoming = accountId !== null && entry.toAccountId === accountId;
		const [own, other] = incoming
			? [entry.toAccountId!, entry.accountId]
			: [entry.accountId, entry.toAccountId];
		const category = entry.categoryId ? categories.get(entry.categoryId) : undefined;
		return {
			key: entry.key,
			date: entry.date,
			name: entry.name,
			type: entry.type,
			amountCents: cents(
				incoming || entry.type === 'income' ? entry.amountCents : -entry.amountCents
			),
			accountName: names.get(own) ?? '',
			counterAccountName: other ? (names.get(other) ?? null) : null,
			categoryName: category?.name ?? null,
			categoryColor: category?.color ?? null,
			categoryIcon: category?.icon ?? null,
			href: entry.href
		};
	};

	const visible = all.filter(
		(entry) =>
			accountId === null || entry.accountId === accountId || entry.toAccountId === accountId
	);
	const overdue = visible.filter((entry) => entry.date <= today).map(toRow);
	const planned = Map.groupBy(
		visible.filter((entry) => entry.date > today).map(toRow),
		(row) => row.date
	);
	const bookedDays = new Map(
		groupByDay(
			listTransactions(
				db,
				{ accountId: accountId ?? undefined, from: tomorrow },
				MAX_FUTURE_BOOKINGS
			).rows
		).map((group) => [group.date, group])
	);

	const dates = [...new Set([...planned.keys(), ...bookedDays.keys()])].sort().reverse();
	const totals = totalsOn([...booked, ...plannedMoves(all)], dates);
	const sumOf = (rows: PlannedRow[]) =>
		rows.reduce((sum, row) => sum + (row.type === 'transfer' ? 0 : row.amountCents), 0);

	const groups: UpcomingGroup[] = dates.map((date) => ({
		date,
		sumCents: cents((bookedDays.get(date)?.sumCents ?? 0) + sumOf(planned.get(date) ?? [])),
		// later than the outlook the planned bookings are missing, so the amount would be wrong
		availableCents: scope && date <= until ? totals.get(date)! : null,
		booked: bookedDays.get(date)?.rows ?? [],
		planned: planned.get(date) ?? []
	}));
	if (overdue.length > 0) {
		const now = totalsOn(booked, [today]).get(today)!;
		const waitingCents = plannedMoves(all.filter((entry) => entry.date <= today)).reduce(
			(sum, move) => sum + move.amountCents,
			0
		);
		groups.push({
			date: null,
			sumCents: cents(sumOf(overdue)),
			availableCents: scope ? cents(now + waitingCents) : null,
			booked: [],
			planned: overdue
		});
	}
	return groups;
}
