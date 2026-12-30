import { and, asc, eq, isNull, lte, max } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import {
	pendingBookings,
	savingsPlans,
	securities,
	trades,
	type Interval
} from '#lib/db/schema.ts';
import { addDays, formatDate, toIsoDate } from '#lib/dates.ts';
import { amountOn, type AmountPlan } from '#lib/domain/amount-changes.ts';
import { dueDateAfterEdit, dueDates, firstDueDate } from '#lib/domain/recurring.ts';
import { uuidv7 } from '#lib/ids.ts';
import {
	fromMicro,
	priceColumns,
	priceFromColumns,
	quantityFromText,
	quantityFromTotal,
	quantityToText,
	type Cents
} from '#lib/money/index.ts';
import { setAmountFromToday, withAmounts } from './amount-changes.ts';
import { createTrade, getSecurity, latestEurPrice, type TradeInput } from './portfolio.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t } from '#lib/i18n/savingsPlans/index.ts';

/** `amountCents` is the amount of today, `amounts` knows every other day. */
export type SavingsPlan = typeof savingsPlans.$inferSelect & { amounts: AmountPlan };

export interface SavingsPlanInput {
	accountId: string;
	securityId: string;
	amountCents: Cents;
	interval: Interval;
	dayOfMonth: number | null;
	startDate: string;
	endDate: string | null;
	fundingAccountId: string | null;
	active: boolean;
}

function normalized(input: SavingsPlanInput): SavingsPlanInput {
	return {
		...input,
		dayOfMonth:
			input.interval === 'weekly'
				? null
				: (input.dayOfMonth ?? Number(input.startDate.slice(8, 10)))
	};
}

export function listSavingsPlans(db: Db, today: string = toIsoDate()) {
	const rows = db
		.select({ plan: savingsPlans, securityName: securities.name })
		.from(savingsPlans)
		.innerJoin(securities, eq(securities.id, savingsPlans.securityId))
		.orderBy(asc(savingsPlans.nextDueDate))
		.all();
	const plans = withAmounts(
		db,
		'savingsPlanId',
		rows.map((row) => row.plan),
		today
	);
	return rows.map(({ securityName }, index) => ({ plan: plans[index], securityName }));
}

export function getSavingsPlan(
	db: Db,
	id: string,
	today: string = toIsoDate()
): SavingsPlan | undefined {
	const rows = db.select().from(savingsPlans).where(eq(savingsPlans.id, id)).all();
	return withAmounts(db, 'savingsPlanId', rows, today)[0];
}

export function createSavingsPlan(db: Db, input: SavingsPlanInput): string {
	const data = normalized(input);
	const id = uuidv7();
	db.insert(savingsPlans)
		.values({
			id,
			...data,
			nextDueDate: firstDueDate(data.interval, data.startDate, data.dayOfMonth)
		})
		.run();
	return id;
}

/** Date of the latest purchase that was made or waits for confirmation. */
function lastRunOf(db: Db, id: string): string | null {
	const bought = db
		.select({ date: max(trades.date) })
		.from(trades)
		.where(and(eq(trades.savingsPlanId, id), isNull(trades.deletedAt)))
		.get();
	const waiting = db
		.select({ date: max(pendingBookings.dueDate) })
		.from(pendingBookings)
		.where(eq(pendingBookings.savingsPlanId, id))
		.get();
	return (
		[bought?.date, waiting?.date]
			.filter((date) => !!date)
			.sort()
			.at(-1) ?? null
	);
}

export function updateSavingsPlan(
	db: Db,
	id: string,
	input: SavingsPlanInput,
	today: string
): void {
	const existing = getSavingsPlan(db, id, today);
	if (!existing) return;
	const { amountCents, ...data } = normalized(input);
	const nextDueDate = dueDateAfterEdit(existing, data, lastRunOf(db, id), today);
	db.update(savingsPlans)
		.set({ ...data, nextDueDate })
		.where(eq(savingsPlans.id, id))
		.run();
	setAmountFromToday(db, { savingsPlanId: id }, amountCents, today);
}

export function deleteSavingsPlan(db: Db, id: string): void {
	db.transaction((tx) => {
		tx.update(trades).set({ savingsPlanId: null }).where(eq(trades.savingsPlanId, id)).run();
		tx.delete(pendingBookings).where(eq(pendingBookings.savingsPlanId, id)).run();
		tx.delete(savingsPlans).where(eq(savingsPlans.id, id)).run();
	});
}

function alreadyExecuted(db: Db, planId: string, date: string): boolean {
	return (
		db
			.select({ id: trades.id })
			.from(trades)
			.where(and(eq(trades.savingsPlanId, planId), eq(trades.date, date)))
			.limit(1)
			.get() !== undefined
	);
}

/** A new security may get its first price only a few days after the plan was due. */
const FIRST_PRICE_DAYS = 7;

/**
 * The purchase a plan makes on a due date: the fixed amount buys as many shares as the last
 * known price allows, or the first one within a week after it. Returns null without a price.
 */
function purchaseFor(db: Db, plan: SavingsPlan, date: string, today: string): TradeInput | null {
	const security = getSecurity(db, plan.securityId);
	if (!security) return null;
	let price = latestEurPrice(db, security, date);
	for (let days = 1; !price && days <= FIRST_PRICE_DAYS && addDays(date, days) <= today; days++)
		price = latestEurPrice(db, security, addDays(date, days));
	if (!price || price.price <= 0n) return null;
	const amountCents = amountOn(plan.amounts, date);
	return {
		accountId: plan.accountId,
		securityId: plan.securityId,
		date,
		type: 'buy',
		quantity: quantityFromTotal(amountCents, price.price, security.quantityDecimals),
		price: price.price,
		amountCents,
		feesCents: 0 as Cents,
		taxesCents: 0 as Cents,
		splitRatio: null,
		note: commonTexts.savingsPlan,
		cashAccountId: plan.fundingAccountId,
		savingsPlanId: plan.id
	};
}

export interface PlanRunResult {
	executed: number;
	pending: number;
	errors: string[];
}

/**
 * Executes all savings plans that are due up to `today` as purchases (or notes them for
 * confirmation). A plan without any known price waits – it is tried again on the next run.
 */
export function runSavingsPlans(db: Db, today: string, autoBook: boolean): PlanRunResult {
	const result: PlanRunResult = { executed: 0, pending: 0, errors: [] };
	const due = db
		.select({ plan: savingsPlans, securityName: securities.name })
		.from(savingsPlans)
		.innerJoin(securities, eq(securities.id, savingsPlans.securityId))
		.where(and(eq(savingsPlans.active, true), lte(savingsPlans.nextDueDate, today)))
		.all();
	const plans = withAmounts(
		db,
		'savingsPlanId',
		due.map((row) => row.plan),
		today
	);
	for (const [index, { securityName }] of due.entries()) {
		const plan = plans[index];
		const schedule = dueDates(plan, today);
		let stoppedAt: string | null = null;
		for (const date of schedule.dates) {
			if (alreadyExecuted(db, plan.id, date)) continue;
			const purchase = purchaseFor(db, plan, date, today);
			if (!purchase) {
				result.errors.push(t.noPrice(securityName, formatDate(date)));
				stoppedAt = date;
				break;
			}
			if (autoBook) {
				try {
					createTrade(db, purchase);
					result.executed++;
				} catch (error) {
					result.errors.push(
						t.failed(securityName, error instanceof Error ? error.message : String(error))
					);
					stoppedAt = date;
					break;
				}
			} else {
				const inserted = db
					.insert(pendingBookings)
					.values({
						id: uuidv7(),
						savingsPlanId: plan.id,
						dueDate: date,
						payload: purchaseToJson(purchase)
					})
					.onConflictDoNothing()
					.run();
				result.pending += inserted.changes;
			}
		}
		db.update(savingsPlans)
			.set(
				stoppedAt
					? { nextDueDate: stoppedAt }
					: { nextDueDate: schedule.nextDueDate, active: !schedule.finished }
			)
			.where(eq(savingsPlans.id, plan.id))
			.run();
	}
	return result;
}

/** A waiting purchase as JSON: the quantity (BigInt) as text, the price like in the database. */
export function purchaseToJson(purchase: TradeInput): string {
	const { price, ...rest } = purchase;
	const stored = price === null ? null : priceColumns(price);
	return JSON.stringify({
		...rest,
		priceE4: stored?.e4 ?? null,
		priceE12: stored?.e12 ?? null,
		quantity: purchase.quantity === null ? null : quantityToText(purchase.quantity)
	});
}

/** Reads a waiting purchase, also one saved before December 2026 (`quantityMicro`). */
export function purchaseFromJson(json: string): TradeInput {
	const { quantityMicro, quantity, priceE4, priceE12, ...rest } = JSON.parse(json) as Omit<
		TradeInput,
		'quantity' | 'price'
	> & {
		priceE4?: number | null;
		priceE12?: number | null;
		quantity?: string | null;
		quantityMicro?: number | null;
	};
	return {
		...rest,
		price: typeof priceE4 === 'number' ? priceFromColumns(priceE4, priceE12) : null,
		quantity:
			typeof quantity === 'string'
				? quantityFromText(quantity)
				: typeof quantityMicro === 'number'
					? fromMicro(quantityMicro)
					: null
	};
}

/** Waiting purchases with the amount that will be bought for: the one of the due date. */
export function listPendingPlans(db: Db) {
	return db
		.select({
			id: pendingBookings.id,
			dueDate: pendingBookings.dueDate,
			securityName: securities.name,
			payload: pendingBookings.payload,
			planAmountCents: savingsPlans.amountCents
		})
		.from(pendingBookings)
		.innerJoin(savingsPlans, eq(savingsPlans.id, pendingBookings.savingsPlanId))
		.innerJoin(securities, eq(securities.id, savingsPlans.securityId))
		.orderBy(asc(pendingBookings.dueDate))
		.all()
		.map(({ payload, planAmountCents, ...item }) => ({
			...item,
			amountCents: purchaseFromJson(payload).amountCents ?? planAmountCents
		}));
}

/** Confirms a waiting plan execution (buys) or skips it. Returns false if it was not a plan. */
export function resolvePendingPlan(db: Db, id: string, book: boolean): boolean {
	const pending = db.select().from(pendingBookings).where(eq(pendingBookings.id, id)).get();
	if (!pending?.savingsPlanId) return false;
	if (book && !alreadyExecuted(db, pending.savingsPlanId, pending.dueDate)) {
		createTrade(db, purchaseFromJson(pending.payload));
	}
	db.delete(pendingBookings).where(eq(pendingBookings.id, id)).run();
	return true;
}
