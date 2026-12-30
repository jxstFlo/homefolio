import { and, asc, eq, isNull, lte, max } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { pendingBookings, recurring, transactions, type Interval } from '#lib/db/schema.ts';
import { toIsoDate } from '#lib/dates.ts';
import { amountOn, type AmountPlan } from '#lib/domain/amount-changes.ts';
import { dueDateAfterEdit, dueDates, firstDueDate } from '#lib/domain/recurring.ts';
import { uuidv7 } from '#lib/ids.ts';
import type { Cents } from '#lib/money/index.ts';
import { setAmountFromToday, withAmounts } from './amount-changes.ts';
import { getCategory } from './categories.ts';
import { createTransaction, type TransactionInput } from './transactions.ts';

/** `amountCents` is the amount of today, `amounts` knows every other day. */
export type Recurring = typeof recurring.$inferSelect & { amounts: AmountPlan };

export interface RecurringInput {
	name: string;
	type: 'expense' | 'income' | 'transfer';
	accountId: string;
	toAccountId: string | null;
	amountCents: Cents;
	categoryId: string | null;
	payee: string | null;
	interval: Interval;
	dayOfMonth: number | null;
	startDate: string;
	endDate: string | null;
	isSubscription: boolean;
	cancelByDate: string | null;
	active: boolean;
}

function normalized(input: RecurringInput): RecurringInput {
	return {
		...input,
		toAccountId: input.type === 'transfer' ? input.toAccountId : null,
		categoryId: input.type === 'transfer' ? null : input.categoryId,
		dayOfMonth:
			input.interval === 'weekly'
				? null
				: (input.dayOfMonth ?? Number(input.startDate.slice(8, 10)))
	};
}

export function listRecurring(db: Db, today: string = toIsoDate()): Recurring[] {
	const rows = db
		.select()
		.from(recurring)
		.orderBy(asc(recurring.nextDueDate), asc(recurring.name))
		.all();
	return withAmounts(db, 'recurringId', rows, today);
}

export function getRecurring(
	db: Db,
	id: string,
	today: string = toIsoDate()
): Recurring | undefined {
	const rows = db.select().from(recurring).where(eq(recurring.id, id)).all();
	return withAmounts(db, 'recurringId', rows, today)[0];
}

export function createRecurring(db: Db, input: RecurringInput): string {
	const data = normalized(input);
	const id = uuidv7();
	db.insert(recurring)
		.values({
			id,
			...data,
			nextDueDate: firstDueDate(data.interval, data.startDate, data.dayOfMonth)
		})
		.run();
	return id;
}

/** Date of the latest run that was booked or waits for confirmation. */
function lastRunOf(db: Db, id: string): string | null {
	const booked = db
		.select({ date: max(transactions.date) })
		.from(transactions)
		.where(and(eq(transactions.recurringId, id), isNull(transactions.deletedAt)))
		.get();
	const waiting = db
		.select({ date: max(pendingBookings.dueDate) })
		.from(pendingBookings)
		.where(eq(pendingBookings.recurringId, id))
		.get();
	return (
		[booked?.date, waiting?.date]
			.filter((date) => !!date)
			.sort()
			.at(-1) ?? null
	);
}

/**
 * Updates a standing order. When the schedule changes or a pause ends, the next due date is
 * recalculated from today on – runs that already happened are never booked again. A new amount
 * applies from today on as well; the old one stays in the history.
 */
export function updateRecurring(db: Db, id: string, input: RecurringInput, today: string): void {
	const existing = getRecurring(db, id, today);
	if (!existing) return;
	const { amountCents, ...data } = normalized(input);
	const nextDueDate = dueDateAfterEdit(existing, data, lastRunOf(db, id), today);
	db.update(recurring)
		.set({ ...data, nextDueDate })
		.where(eq(recurring.id, id))
		.run();
	setAmountFromToday(db, { recurringId: id }, amountCents, today);
}

export function deleteRecurring(db: Db, id: string): void {
	db.transaction((tx) => {
		tx.update(transactions)
			.set({ recurringId: null })
			.where(eq(transactions.recurringId, id))
			.run();
		tx.delete(pendingBookings).where(eq(pendingBookings.recurringId, id)).run();
		tx.delete(recurring).where(eq(recurring.id, id)).run();
	});
}

function bookingFor(item: Recurring, date: string): TransactionInput {
	return {
		type: item.type,
		accountId: item.accountId,
		toAccountId: item.toAccountId,
		date,
		amountCents: amountOn(item.amounts, date),
		categoryId: item.categoryId,
		payee: item.payee ?? item.name,
		source: 'recurring',
		recurringId: item.id
	};
}

function alreadyBooked(db: Db, recurringId: string, date: string): boolean {
	return (
		db
			.select({ id: transactions.id })
			.from(transactions)
			.where(and(eq(transactions.recurringId, recurringId), eq(transactions.date, date)))
			.limit(1)
			.get() !== undefined
	);
}

export interface RecurringRunResult {
	booked: number;
	pending: number;
	errors: string[];
}

/**
 * Books all standing orders that are due up to `today` – or, when automatic booking is
 * switched off, notes them for confirmation. Safe to run any number of times: each due
 * date is handled exactly once.
 */
export function runRecurring(db: Db, today: string, autoBook: boolean): RecurringRunResult {
	const result: RecurringRunResult = { booked: 0, pending: 0, errors: [] };
	const due = db
		.select()
		.from(recurring)
		.where(and(eq(recurring.active, true), lte(recurring.nextDueDate, today)))
		.all();
	for (const item of withAmounts(db, 'recurringId', due, today)) {
		const schedule = dueDates(item, today);
		for (const date of schedule.dates) {
			if (alreadyBooked(db, item.id, date)) continue;
			if (autoBook) {
				try {
					createTransaction(db, bookingFor(item, date));
					result.booked++;
				} catch (error) {
					result.errors.push(
						`${item.name}: ${error instanceof Error ? error.message : String(error)}`
					);
				}
			} else {
				const inserted = db
					.insert(pendingBookings)
					.values({
						id: uuidv7(),
						recurringId: item.id,
						dueDate: date,
						payload: JSON.stringify(bookingFor(item, date))
					})
					.onConflictDoNothing()
					.run();
				result.pending += inserted.changes;
			}
		}
		db.update(recurring)
			.set({ nextDueDate: schedule.nextDueDate, active: !schedule.finished })
			.where(eq(recurring.id, item.id))
			.run();
	}
	return result;
}

export interface PendingBooking {
	id: string;
	dueDate: string;
	name: string;
	type: 'expense' | 'income' | 'transfer';
	amountCents: Cents;
}

/** Waiting bookings with the amount that will be booked: the one of the due date (`payload`). */
export function listPendingRecurring(db: Db): PendingBooking[] {
	return db
		.select({
			id: pendingBookings.id,
			dueDate: pendingBookings.dueDate,
			name: recurring.name,
			payload: pendingBookings.payload
		})
		.from(pendingBookings)
		.innerJoin(recurring, eq(recurring.id, pendingBookings.recurringId))
		.where(isNull(pendingBookings.savingsPlanId))
		.orderBy(asc(pendingBookings.dueDate))
		.all()
		.map(({ payload, ...item }) => {
			const { type, amountCents } = JSON.parse(payload) as TransactionInput;
			return { ...item, type, amountCents };
		});
}

/** The noted booking; a category merged in the meantime is replaced by the one it went into. */
function bookingFromPending(db: Db, recurringId: string, payload: string): TransactionInput {
	const input = JSON.parse(payload) as TransactionInput;
	if (input.categoryId && !getCategory(db, input.categoryId))
		input.categoryId = getRecurring(db, recurringId)?.categoryId ?? null;
	return input;
}

/** Confirms a waiting booking (books it) or skips it (`book` = false). */
export function resolvePendingRecurring(db: Db, id: string, book: boolean): void {
	const pending = db.select().from(pendingBookings).where(eq(pendingBookings.id, id)).get();
	if (!pending || !pending.recurringId) return;
	if (book && !alreadyBooked(db, pending.recurringId, pending.dueDate)) {
		createTransaction(db, bookingFromPending(db, pending.recurringId, pending.payload));
	}
	db.delete(pendingBookings).where(eq(pendingBookings.id, id)).run();
}

/** Active standing orders that fall due up to `until`, each with the amount of its due date. */
export function upcomingRecurring(db: Db, until: string): Recurring[] {
	const rows = db
		.select()
		.from(recurring)
		.where(and(eq(recurring.active, true), lte(recurring.nextDueDate, until)))
		.orderBy(asc(recurring.nextDueDate))
		.all();
	return withAmounts(db, 'recurringId', rows, until).map((item) => ({
		...item,
		amountCents: amountOn(item.amounts, item.nextDueDate)
	}));
}
