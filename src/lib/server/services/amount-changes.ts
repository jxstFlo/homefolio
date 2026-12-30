// Planned amounts of standing orders and savings plans ("from 1 February it is 15,99 €").
// The calculation is in src/lib/domain/amount-changes.ts.
import { and, asc, eq, gte, isNull } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import {
	amountChanges,
	pendingBookings,
	recurring,
	savingsPlans,
	securities,
	trades,
	transactions
} from '#lib/db/schema.ts';
import { amountOn, changeOn, type AmountPlan } from '#lib/domain/amount-changes.ts';
import { firstDueDate } from '#lib/domain/recurring.ts';
import { uuidv7 } from '#lib/ids.ts';
import {
	priceFromColumns,
	quantityFromTotal,
	quantityToText,
	type Cents
} from '#lib/money/index.ts';
import { t } from '#lib/i18n/amounts/index.ts';

export type AmountOwner = { recurringId: string } | { savingsPlanId: string };
export type StoredAmountChange = typeof amountChanges.$inferSelect;

const ownedBy = (owner: AmountOwner) =>
	'recurringId' in owner
		? eq(amountChanges.recurringId, owner.recurringId)
		: eq(amountChanges.savingsPlanId, owner.savingsPlanId);

const waitingFor = (owner: AmountOwner) =>
	'recurringId' in owner
		? eq(pendingBookings.recurringId, owner.recurringId)
		: eq(pendingBookings.savingsPlanId, owner.savingsPlanId);

/** The changes of one standing order or savings plan, the oldest first. */
export function changesOf(db: Db, owner: AmountOwner): StoredAmountChange[] {
	return db
		.select()
		.from(amountChanges)
		.where(ownedBy(owner))
		.orderBy(asc(amountChanges.validFrom))
		.all();
}

function ownerRow(db: Db, owner: AmountOwner) {
	return 'recurringId' in owner
		? db.select().from(recurring).where(eq(recurring.id, owner.recurringId)).get()
		: db.select().from(savingsPlans).where(eq(savingsPlans.id, owner.savingsPlanId)).get();
}

function planOf(db: Db, owner: AmountOwner): AmountPlan | undefined {
	const row = ownerRow(db, owner);
	return row && { baseCents: row.amountCents, changes: changesOf(db, owner) };
}

/**
 * Adds to rows of `recurring` or `savings_plans` when which amount applies. `amountCents`
 * becomes the amount of `today`; the first amount stays in `amounts.baseCents`.
 */
export function withAmounts<T extends { id: string; amountCents: Cents }>(
	db: Db,
	kind: 'recurringId' | 'savingsPlanId',
	rows: T[],
	today: string
): (T & { amounts: AmountPlan })[] {
	const all = rows.length > 0 ? db.select().from(amountChanges).all() : [];
	return rows.map((row) => {
		const amounts = {
			baseCents: row.amountCents,
			changes: all.filter((change) => change[kind] === row.id)
		};
		return { ...row, amountCents: amountOn(amounts, today), amounts };
	});
}

/**
 * Bookings that still wait for confirmation were noted with the amount of that time. Where a
 * change of the plan means another amount for their due date, they get the new one.
 */
function updatePending(db: Db, owner: AmountOwner, before: AmountPlan, after: AmountPlan): void {
	const waiting = db.select().from(pendingBookings).where(waitingFor(owner)).all();
	for (const { id, dueDate, payload } of waiting) {
		const amountCents = amountOn(after, dueDate);
		if (amountCents === amountOn(before, dueDate)) continue;
		const booking = { ...(JSON.parse(payload) as Record<string, unknown>), amountCents };
		db.update(pendingBookings)
			.set({
				payload: JSON.stringify(
					'savingsPlanId' in owner ? withShares(db, booking, amountCents) : booking
				)
			})
			.where(eq(pendingBookings.id, id))
			.run();
	}
}

/** A waiting purchase: the new amount buys another number of shares at the noted price. */
function withShares(db: Db, purchase: Record<string, unknown>, amountCents: Cents) {
	const security = db
		.select({ decimals: securities.quantityDecimals })
		.from(securities)
		.where(eq(securities.id, String(purchase.securityId)))
		.get();
	if (!security || typeof purchase.priceE4 !== 'number') return purchase;
	const quantity = quantityFromTotal(
		amountCents,
		priceFromColumns(purchase.priceE4, purchase.priceE12 as number | null | undefined),
		security.decimals
	);
	return { ...purchase, quantity: quantityToText(quantity) };
}

/** Runs a change of the plan and brings waiting bookings in line with it. */
function changePlan(db: Db, owner: AmountOwner, change: (tx: Db) => void): void {
	db.transaction((transaction) => {
		const tx = transaction as unknown as Db;
		const before = planOf(tx, owner);
		change(tx);
		const after = planOf(tx, owner);
		if (before && after) updatePending(tx, owner, before, after);
	});
}

function insertChange(db: Db, owner: AmountOwner, validFrom: string, amountCents: Cents): string {
	const id = uuidv7();
	const now = new Date().toISOString();
	db.insert(amountChanges)
		.values({ id, ...owner, validFrom, amountCents, createdAt: now, updatedAt: now })
		.run();
	return id;
}

function updateChange(
	db: Db,
	id: string,
	values: Partial<{ validFrom: string; amountCents: Cents }>
): void {
	db.update(amountChanges)
		.set({ ...values, updatedAt: new Date().toISOString() })
		.where(eq(amountChanges.id, id))
		.run();
}

export interface AmountChangeInput {
	/** Set when an existing change is corrected. */
	id?: string;
	validFrom: string;
	amountCents: Cents;
}

export type SaveAmountChangeResult =
	{ ok: true; id: string } | { ok: false; errors: Record<string, string> };

/** Adds or corrects a planned amount. Bookings that already exist are never changed. */
export function saveAmountChange(
	db: Db,
	owner: AmountOwner,
	input: AmountChangeInput
): SaveAmountChangeResult {
	const row = ownerRow(db, owner);
	if (!row) return { ok: false, errors: { _form: t.entryGone } };
	const existing = changesOf(db, owner);
	if (input.id && !existing.some((change) => change.id === input.id))
		return { ok: false, errors: { _form: t.amountGone } };

	const { validFrom, amountCents } = input;
	const refuse = (message: string) => ({ ok: false as const, errors: { validFrom: message } });
	if (validFrom <= firstDueDate(row.interval, row.startDate, row.dayOfMonth))
		return refuse(t.afterFirst);
	if (row.endDate && validFrom > row.endDate) return refuse(t.alreadyEnded);
	if (existing.some((change) => change.validFrom === validFrom && change.id !== input.id))
		return refuse(t.dayTaken);

	let id = input.id ?? '';
	changePlan(db, owner, (tx) => {
		if (input.id) updateChange(tx, input.id, { validFrom, amountCents });
		else id = insertChange(tx, owner, validFrom, amountCents);
	});
	return { ok: true, id };
}

export function deleteAmountChange(db: Db, id: string): void {
	const change = db.select().from(amountChanges).where(eq(amountChanges.id, id)).get();
	if (!change) return;
	const owner = change.recurringId
		? { recurringId: change.recurringId }
		: { savingsPlanId: change.savingsPlanId! };
	changePlan(db, owner, (tx) => tx.delete(amountChanges).where(eq(amountChanges.id, id)).run());
}

/**
 * Did this standing order or plan run on or after a day (null = ever)? A run that still waits
 * for confirmation counts, too: it was due with the old amount.
 */
function ranSince(db: Db, owner: AmountOwner, date: string | null): boolean {
	const waiting = db
		.select({ id: pendingBookings.id })
		.from(pendingBookings)
		.where(and(waitingFor(owner), date ? gte(pendingBookings.dueDate, date) : undefined))
		.limit(1)
		.get();
	if (waiting) return true;
	const row =
		'recurringId' in owner
			? db
					.select({ id: transactions.id })
					.from(transactions)
					.where(
						and(
							eq(transactions.recurringId, owner.recurringId),
							isNull(transactions.deletedAt),
							date ? gte(transactions.date, date) : undefined
						)
					)
					.limit(1)
					.get()
			: db
					.select({ id: trades.id })
					.from(trades)
					.where(
						and(
							eq(trades.savingsPlanId, owner.savingsPlanId),
							isNull(trades.deletedAt),
							date ? gte(trades.date, date) : undefined
						)
					)
					.limit(1)
					.get();
	return row !== undefined;
}

/**
 * A new amount from the form of the standing order: it applies from today on. The old amount
 * stays in the history if it was ever used; otherwise it was a mistake and is replaced.
 */
export function setAmountFromToday(
	db: Db,
	owner: AmountOwner,
	amountCents: Cents,
	today: string
): void {
	const plan = planOf(db, owner);
	if (!plan || amountOn(plan, today) === amountCents) return;
	changePlan(db, owner, (tx) => {
		const current = changeOn(changesOf(tx, owner), today);
		if (current?.validFrom !== today && ranSince(tx, owner, current?.validFrom ?? null))
			insertChange(tx, owner, today, amountCents);
		else if (current) updateChange(tx, current.id, { amountCents });
		else if ('recurringId' in owner)
			tx.update(recurring).set({ amountCents }).where(eq(recurring.id, owner.recurringId)).run();
		else
			tx.update(savingsPlans)
				.set({ amountCents })
				.where(eq(savingsPlans.id, owner.savingsPlanId))
				.run();
	});
}
