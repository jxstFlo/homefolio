// What the standing orders in the categories of a budget cost in a month, and which of their
// amounts will change – so a budget can be adjusted before a price goes up.
import { and, eq, gte, isNull, lte, or } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { categories, pendingBookings, transactions } from '#lib/db/schema.ts';
import { firstDayOfMonth, lastDayOfMonth, monthOf } from '#lib/dates.ts';
import { amountOn, nextAmountChange } from '#lib/domain/amount-changes.ts';
import { dueDates } from '#lib/domain/recurring.ts';
import { sumCents, type Cents } from '#lib/money/index.ts';
import { listRecurring, type Recurring } from './recurring.ts';

export interface BudgetOrders {
	/** Active standing orders (expenses) in the categories of the budget. */
	count: number;
	/** Booked, waiting for confirmation and still due in the month. */
	monthCents: Cents;
	/** The next new amount of each active standing order, the earliest first. */
	changes: { id: string; name: string; validFrom: string; oldCents: Cents; newCents: Cents }[];
	/** What the standing orders cost in the month of the first change. */
	afterChange: { month: string; cents: Cents } | null;
}

function costInMonth(db: Db, order: Recurring, month: string): Cents {
	const from = firstDayOfMonth(month);
	const to = lastDayOfMonth(month);
	const booked = db
		.select({ amountCents: transactions.amountCents })
		.from(transactions)
		.where(
			and(
				eq(transactions.recurringId, order.id),
				isNull(transactions.deletedAt),
				gte(transactions.date, from),
				lte(transactions.date, to)
			)
		)
		.all()
		.map((row) => Math.abs(row.amountCents) as Cents);
	const waiting = db
		.select({ payload: pendingBookings.payload })
		.from(pendingBookings)
		.where(
			and(
				eq(pendingBookings.recurringId, order.id),
				gte(pendingBookings.dueDate, from),
				lte(pendingBookings.dueDate, to)
			)
		)
		.all()
		.map((row) => (JSON.parse(row.payload) as { amountCents: Cents }).amountCents);
	const due = order.active
		? dueDates(order, to)
				.dates.filter((date) => date >= from)
				.map((date) => amountOn(order.amounts, date))
		: [];
	return sumCents([...booked, ...waiting, ...due]);
}

/** A budget on a parent category also counts its sub-categories, like the spending does. */
export function budgetOrders(
	db: Db,
	categoryId: string,
	month: string,
	today: string
): BudgetOrders {
	const ids = new Set(
		db
			.select({ id: categories.id })
			.from(categories)
			.where(or(eq(categories.id, categoryId), eq(categories.parentId, categoryId)))
			.all()
			.map((category) => category.id)
	);
	const orders = listRecurring(db, today).filter(
		(order) => order.type === 'expense' && order.categoryId !== null && ids.has(order.categoryId)
	);
	const cost = (m: string) => sumCents(orders.map((order) => costInMonth(db, order, m)));
	const monthCents = cost(month);
	const changes = orders
		.filter((order) => order.active)
		.flatMap((order) => {
			const next = nextAmountChange(order.amounts, today);
			return next
				? [
						{
							id: order.id,
							name: order.name,
							validFrom: next.validFrom,
							oldCents: order.amountCents,
							newCents: next.amountCents
						}
					]
				: [];
		})
		.sort((a, b) => a.validFrom.localeCompare(b.validFrom));
	const first = changes.length > 0 ? monthOf(changes[0].validFrom) : null;
	return {
		count: orders.filter((order) => order.active).length,
		monthCents,
		changes,
		afterChange: first === null ? null : { month: first, cents: cost(first) }
	};
}
