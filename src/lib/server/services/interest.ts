// Interest of savings accounts and fixed deposits: the list of rates (each from a day on), the
// monthly/yearly payout, what a late change means for payouts that are already booked, and what
// ends soon. The calculation itself is in src/lib/domain/interest.ts.
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { accounts, interestRates, transactions, transactionSplits } from '#lib/db/schema.ts';
import { addDays } from '#lib/dates.ts';
import {
	earnsInterest,
	interestDueDate,
	interestForDays,
	nextInterestDue,
	periodStart,
	rateErrors,
	rateOn,
	segmentsNote,
	type InterestAccount,
	type PeriodInterest,
	type RateEntry
} from '#lib/domain/interest.ts';
import { dailyBalances } from '#lib/domain/networth.ts';
import { uuidv7 } from '#lib/ids.ts';
import { cents, type Cents } from '#lib/money/index.ts';
import { getAccount, listAccounts, type Account } from './accounts.ts';
import { interestCategory } from './categories.ts';
import { markSnapshotsDirty } from './dirty.ts';
import { createTransaction } from './transactions.ts';
import { de as deCategories } from '#lib/i18n/categories/de.ts';
import { LANGUAGES } from '#lib/i18n/language.ts';
import { inLanguage } from '../language.ts';
import { t } from '#lib/i18n/interest/index.ts';

export type InterestRate = typeof interestRates.$inferSelect;
type EarningAccount = Account & InterestAccount;

const isEarning = (account: Account): account is EarningAccount => earnsInterest(account.type);

/** Rates of an account, the latest first; a promotional rate stands above the normal one. */
export function listRates(db: Db, accountId: string): InterestRate[] {
	return db
		.select()
		.from(interestRates)
		.where(eq(interestRates.accountId, accountId))
		.orderBy(desc(interestRates.validFrom), desc(interestRates.validUntil))
		.all();
}

// --- Calculation -------------------------------------------------------------

function bookingsOf(db: Db, accountId: string) {
	return db
		.select({
			accountId: transactions.accountId,
			date: transactions.date,
			amountCents: transactions.amountCents
		})
		.from(transactions)
		.where(and(eq(transactions.accountId, accountId), isNull(transactions.deletedAt)))
		.all();
}

/** End-of-day balances of the account up to `to` (inclusive). */
const balances = (db: Db, account: Account, to: string) =>
	dailyBalances([account], bookingsOf(db, account.id), to);

/** Bookings the app made as interest payouts (standing orders have a `recurringId`). */
export const INTEREST_PAYEE = deCategories.defaults.interest;

/** Was the note written by the app? It may date from when the app spoke the other language. */
const isSegmentsNote = (note: string, segments: Parameters<typeof segmentsNote>[0]) =>
	LANGUAGES.some((language) => note === inLanguage(language, () => segmentsNote(segments)));
export const isInterestPayout = and(
	eq(transactions.type, 'income'),
	eq(transactions.source, 'recurring'),
	isNull(transactions.recurringId)
);
const isPayout = (accountId: string) =>
	and(eq(transactions.accountId, accountId), isInterestPayout);

/**
 * Days are only counted while a rate applies, so `interestFrom` only says up to where interest
 * is paid. It starts with the running period: earlier ones are never booked afterwards.
 */
function syncInterestFrom(db: Db, accountId: string, today: string): void {
	const account = getAccount(db, accountId);
	if (!account) return;
	let from: string | null = null;
	if (isEarning(account) && listRates(db, accountId).length > 0) {
		const lastPayout = db
			.select({ date: sql<string | null>`max(${transactions.date})` })
			.from(transactions)
			.where(isPayout(accountId))
			.get()?.date;
		const start = periodStart(account, today);
		const unpaid = lastPayout && lastPayout > start ? lastPayout : start;
		from = account.interestFrom && account.interestFrom < unpaid ? account.interestFrom : unpaid;
	}
	if (from !== account.interestFrom)
		db.update(accounts).set({ interestFrom: from }).where(eq(accounts.id, accountId)).run();
}

/** After the account form was saved: the type decides whether the account earns interest. */
export function syncInterest(db: Db, accountId: string, today: string): void {
	const account = getAccount(db, accountId);
	if (account && account.type !== 'fixed_deposit' && account.maturityDate !== null) {
		// after the end of the term nothing was earned: the new type starts with its running period
		const ended = account.interestFrom !== null && account.interestFrom >= account.maturityDate;
		db.update(accounts)
			.set({ maturityDate: null, ...(ended ? { interestFrom: null } : {}) })
			.where(eq(accounts.id, accountId))
			.run();
	}
	syncInterestFrom(db, accountId, today);
}

/** Festgeld: the day the term ends (null = open end). */
export function setMaturityDate(
	db: Db,
	accountId: string,
	maturityDate: string | null,
	today: string
): void {
	db.update(accounts).set({ maturityDate }).where(eq(accounts.id, accountId)).run();
	syncInterest(db, accountId, today);
}

// --- Payouts -----------------------------------------------------------------

/**
 * Tagesgeld (monthly) and Festgeld (yearly and at the end): interest is calculated day by day
 * from the balance and the rate of that day and booked as one income in the category for interest
 * on the account itself. Returns the number of bookings; safe to call any number of times.
 */
export function runInterest(db: Db, today: string): number {
	const category = interestCategory(db);
	const earning = db
		.select()
		.from(accounts)
		.where(
			and(isNull(accounts.deletedAt), isNull(accounts.archivedAt), isNotNull(accounts.interestFrom))
		)
		.all()
		.filter(isEarning);
	let payouts = 0;
	for (const account of earning) {
		const rates = listRates(db, account.id);
		let from = account.interestFrom!;
		for (let guard = 0; guard < 600; guard++) {
			const due = interestDueDate(account, from);
			if (due === null || due > today) break;
			const days = balances(db, account, addDays(due, -1)).filter((day) => day.date >= from);
			const interest = interestForDays(days, rates);
			if (interest.totalCents > 0) {
				createTransaction(db, {
					type: 'income',
					accountId: account.id,
					date: due,
					amountCents: interest.totalCents,
					categoryId: category?.id ?? null,
					payee: INTEREST_PAYEE,
					note: segmentsNote(interest.segments),
					source: 'recurring'
				});
				payouts++;
			}
			from = due;
			db.update(accounts).set({ interestFrom: from }).where(eq(accounts.id, account.id)).run();
		}
	}
	return payouts;
}

// --- Changing rates ------------------------------------------------------------

/** A payout that is already booked and would be different with the changed rates. */
export interface PaidBooking {
	id: string;
	date: string;
	bookedCents: Cents;
	/** 0 = the booking would be removed. */
	newCents: Cents;
	note: string | null;
}

export interface PaidChange {
	bookings: PaidBooking[];
	/** Identifies exactly these numbers, so an answer never applies to others. */
	key: string;
}

/**
 * Payouts from `changedFrom` on that the changed rates would alter, oldest first. Later payouts
 * include the interest on the corrected earlier ones. Bookings that were deleted, split or
 * moved to another day are left alone.
 */
function paidBookings(
	db: Db,
	account: EarningAccount,
	before: readonly RateEntry[],
	after: readonly RateEntry[],
	changedFrom: string
): PaidBooking[] {
	const paidUntil = account.interestFrom;
	if (!paidUntil || changedFrom >= paidUntil) return [];
	const days = balances(db, account, addDays(paidUntil, -1));
	if (days.length === 0) return [];
	const result: PaidBooking[] = [];
	let correction = 0;
	let from = periodStart(account, changedFrom > days[0].date ? changedFrom : days[0].date);
	while (from < paidUntil) {
		const due = interestDueDate(account, from);
		if (due === null || due > paidUntil) break;
		const start = from;
		from = due;
		const period = days.filter((day) => day.date >= start && day.date < due);
		const corrected = period.map((day) => ({
			date: day.date,
			valueCents: cents(day.valueCents + correction)
		}));
		const next = interestForDays(corrected, after);
		const previous = interestForDays(period, before);
		if (next.totalCents === previous.totalCents) continue;
		const booking = db
			.select({
				id: transactions.id,
				amountCents: transactions.amountCents,
				note: transactions.note
			})
			.from(transactions)
			.where(
				and(
					isPayout(account.id),
					eq(transactions.date, due),
					isNull(transactions.deletedAt),
					sql`not exists (select 1 from ${transactionSplits} where ${transactionSplits.transactionId} = ${transactions.id})`
				)
			)
			.get();
		if (!booking || booking.amountCents === next.totalCents) continue;
		result.push({
			id: booking.id,
			date: due,
			bookedCents: booking.amountCents,
			newCents: next.totalCents,
			// the user's own note stays
			note:
				booking.note === null || isSegmentsNote(booking.note, previous.segments)
					? segmentsNote(next.segments)
					: booking.note
		});
		correction += next.totalCents - booking.amountCents;
	}
	return result;
}

export interface RateInput {
	/** Set when an existing rate is changed. */
	id?: string | null;
	validFrom: string;
	/** Last day of a promotional rate; null = normal rate. */
	validUntil: string | null;
	rateBp: number;
	/** The normal rate after the promotion – only needed when there is none yet. */
	nextRateBp?: number | null;
	/** What happens with payouts that are already booked (see PaidChange). */
	paid?: { choice: 'keep' | 'update'; key: string } | null;
}

export type SaveRateResult =
	| { ok: true; id: string; changedBookings: number }
	| { ok: false; errors: Record<string, string>; paid?: PaidChange };

/**
 * Adds or changes a rate. When payouts that are already booked would be different, nothing is
 * saved until the user has decided what happens with them.
 */
export function saveRate(
	db: Db,
	accountId: string,
	input: RateInput,
	today: string
): SaveRateResult {
	const account = getAccount(db, accountId);
	if (!account || !isEarning(account)) return { ok: false, errors: { _form: t.noInterest } };
	const before = listRates(db, accountId);
	const old = input.id ? before.find((rate) => rate.id === input.id) : undefined;
	if (input.id && !old) return { ok: false, errors: { _form: t.rateGone } };

	const entry = {
		validFrom: input.validFrom,
		validUntil: input.validUntil,
		rateBp: input.rateBp
	};
	const others: RateEntry[] = before.filter((rate) => rate !== old);
	const errors: Record<string, string> = { ...rateErrors(entry, others) };
	const after = [...others, entry];
	let next: RateEntry | null = null;
	if (entry.validUntil !== null && rateOn(after, addDays(entry.validUntil, 1)) === null) {
		if (input.nextRateBp == null) errors.nextRate = t.normalRateNeeded;
		else {
			next = { validFrom: entry.validFrom, validUntil: null, rateBp: input.nextRateBp };
			after.push(next);
		}
	}
	if (Object.keys(errors).length > 0) return { ok: false, errors };

	const changedFrom = old && old.validFrom < entry.validFrom ? old.validFrom : entry.validFrom;
	const bookings = paidBookings(db, account, before, after, changedFrom);
	const key = bookings.map((booking) => `${booking.id}:${booking.newCents}`).join(',');
	if (
		bookings.length > 0 &&
		(!input.paid || (input.paid.choice === 'update' && input.paid.key !== key))
	) {
		return {
			ok: false,
			errors: {
				_form: bookings.length === 1 ? t.alreadyPaid : t.alreadyPaidSeveral
			},
			paid: { bookings, key }
		};
	}

	const now = new Date().toISOString();
	const id = old?.id ?? uuidv7();
	const update = input.paid?.choice === 'update' ? bookings : [];
	db.transaction((tx) => {
		if (old)
			tx.update(interestRates)
				.set({ ...entry, updatedAt: now })
				.where(eq(interestRates.id, id))
				.run();
		else
			tx.insert(interestRates)
				.values({ id, accountId, ...entry, createdAt: now, updatedAt: now })
				.run();
		if (next)
			tx.insert(interestRates)
				.values({ id: uuidv7(), accountId, ...next, createdAt: now, updatedAt: now })
				.run();
		for (const booking of update) {
			tx.update(transactions)
				.set(
					booking.newCents > 0
						? { amountCents: booking.newCents, note: booking.note, updatedAt: now }
						: { deletedAt: now, updatedAt: now }
				)
				.where(eq(transactions.id, booking.id))
				.run();
		}
	});
	if (update.length > 0) markSnapshotsDirty();
	syncInterestFrom(db, accountId, today);
	return { ok: true, id, changedBookings: update.length };
}

/** Removes a rate. Bookings stay as they are; days that are not paid yet use what is left. */
export function deleteRate(db: Db, id: string, today: string): void {
	const rate = db.select().from(interestRates).where(eq(interestRates.id, id)).get();
	if (!rate) return;
	db.delete(interestRates).where(eq(interestRates.id, id)).run();
	syncInterestFrom(db, rate.accountId, today);
}

// --- What is coming ------------------------------------------------------------

export interface InterestOutlook extends PeriodInterest {
	dueDate: string;
}

/** The next payout if the balance stays as it is; null when none is coming. */
export function interestOutlook(db: Db, account: Account): InterestOutlook | null {
	if (!isEarning(account) || !account.interestFrom) return null;
	const rates = listRates(db, account.id);
	const dueDate = nextInterestDue(account, account.interestFrom, rates);
	if (!dueDate) return null;
	const start = periodStart(account, addDays(dueDate, -1));
	const from = start > account.interestFrom ? start : account.interestFrom;
	const days = balances(db, account, addDays(dueDate, -1)).filter((day) => day.date >= from);
	return { dueDate, ...interestForDays(days, rates) };
}

export interface MaturityOutlook {
	date: string;
	/** Interest that is still to come. */
	interestCents: Cents;
	/** Balance on the end date including that interest. */
	totalCents: Cents;
}

/** Festgeld with an end date: what will be on the account on that day. */
export function maturityOutlook(db: Db, account: Account): MaturityOutlook | null {
	if (!isEarning(account) || account.type !== 'fixed_deposit' || !account.maturityDate) return null;
	const date = account.maturityDate;
	const rates = listRates(db, account.id);
	const days = balances(db, account, date);
	let interest = 0;
	for (let from = account.interestFrom; from !== null && from < date;) {
		const start = from;
		const due = interestDueDate(account, start);
		if (due === null) break;
		const period = days
			.filter((day) => day.date >= start && day.date < due)
			.map((day) => ({ date: day.date, valueCents: cents(day.valueCents + interest) }));
		interest += interestForDays(period, rates).totalCents;
		from = due;
	}
	return {
		date,
		interestCents: cents(interest),
		totalCents: cents((days.at(-1)?.valueCents ?? 0) + interest)
	};
}

export type EndingSoon = {
	id: string;
	accountId: string;
	accountName: string;
	/** Last day of the promotion or end of the term. */
	date: string;
} & (
	{ kind: 'promo'; rateBp: number; nextRateBp: number } | { kind: 'maturity'; totalCents: Cents }
);

/**
 * Promotional rates and fixed deposits that end within the next `days` days, by date. A
 * promotion only counts when the rate gets worse afterwards.
 */
export function endingSoon(db: Db, today: string, days: number): EndingSoon[] {
	const until = addDays(today, days);
	const result: EndingSoon[] = [];
	for (const account of listAccounts(db).filter(isEarning)) {
		const base = { accountId: account.id, accountName: account.name };
		const end = account.type === 'fixed_deposit' ? account.maturityDate : null;
		if (end !== null && end >= today && end <= until) {
			const { totalCents } = maturityOutlook(db, account)!;
			result.push({ ...base, kind: 'maturity', id: account.id, date: end, totalCents });
		}
		const rates = db
			.select()
			.from(interestRates)
			.where(eq(interestRates.accountId, account.id))
			.orderBy(asc(interestRates.validFrom))
			.all();
		for (const rate of rates) {
			const date = rate.validUntil;
			if (date === null || date < today || date > until) continue;
			const nextRateBp = rateOn(rates, addDays(date, 1)) ?? 0;
			if (nextRateBp >= rate.rateBp) continue;
			result.push({ ...base, kind: 'promo', id: rate.id, date, rateBp: rate.rateBp, nextRateBp });
		}
	}
	return result.sort((a, b) => a.date.localeCompare(b.date));
}
