import { and, asc, desc, eq, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import {
	accounts,
	assetValuations,
	banks,
	recurring,
	savingsPlans,
	trades,
	transactions,
	type AccountType
} from '#lib/db/schema.ts';
import { addDays, toIsoDate } from '#lib/dates.ts';
import {
	NO_BANK_KEY,
	noBankIndex,
	orderAccounts,
	reconcileDifference
} from '#lib/domain/accounts.ts';
import { getSetting, setSetting } from '#lib/server/settings.ts';
import { uuidv7 } from '#lib/ids.ts';
import { cents, type Cents } from '#lib/money/index.ts';
import { adjustmentCategory } from './categories.ts';
import { markSnapshotsDirty } from './dirty.ts';
import { t } from '#lib/i18n/accounts/index.ts';

export type Bank = typeof banks.$inferSelect;
export type Account = typeof accounts.$inferSelect;

export class AccountError extends Error {}

// --- Banks -----------------------------------------------------------------

export interface BankInput {
	name: string;
	short: string | null;
	color: string | null;
}

export function listBanks(db: Db): Bank[] {
	return db.select().from(banks).orderBy(asc(banks.sortOrder), asc(banks.name)).all();
}

export function getBank(db: Db, id: string): Bank | undefined {
	return db.select().from(banks).where(eq(banks.id, id)).get();
}

export function createBank(db: Db, input: BankInput): string {
	const id = uuidv7();
	const max = db
		.select({ max: sql<number>`coalesce(max(${banks.sortOrder}), 0)` })
		.from(banks)
		.get();
	// a new bank goes to the end, also after "Ohne Bank" when that was moved there
	const last = Math.max(max?.max ?? 0, getSetting(db, 'no_bank_sort_order') ?? 0);
	db.insert(banks)
		.values({ id, ...input, sortOrder: last + 1 })
		.run();
	return id;
}

export function updateBank(db: Db, id: string, input: BankInput): void {
	db.update(banks).set(input).where(eq(banks.id, id)).run();
}

/** A bank can only be deleted when no account belongs to it any more. */
export function deleteBank(db: Db, id: string): void {
	const used = db
		.select({ id: accounts.id })
		.from(accounts)
		.where(and(eq(accounts.bankId, id), isNull(accounts.deletedAt)))
		.get();
	if (used) throw new AccountError(t.bankInUse);
	db.transaction((tx) => {
		tx.update(accounts).set({ bankId: null }).where(eq(accounts.bankId, id)).run();
		tx.delete(banks).where(eq(banks.id, id)).run();
	});
}

// --- Accounts ----------------------------------------------------------------

export interface AccountInput {
	name: string;
	bankId: string | null;
	type: AccountType;
	openingBalanceCents: Cents;
	openingDate: string;
	includeInNetWorth: boolean;
}

/** Accounts in the order the user chose: by bank, then within the bank (see orderAccounts). */
export function listAccounts(db: Db, options: { includeArchived?: boolean } = {}): Account[] {
	const rows = db
		.select()
		.from(accounts)
		.where(
			and(
				isNull(accounts.deletedAt),
				options.includeArchived ? undefined : isNull(accounts.archivedAt)
			)
		)
		.all();
	return orderAccounts(listBanks(db), rows, getSetting(db, 'no_bank_sort_order'));
}

/** Position of the group "Ohne Bank" among the banks (0 = first). */
export function noBankPosition(db: Db): number {
	return noBankIndex(listBanks(db), getSetting(db, 'no_bank_sort_order'));
}

/**
 * "Bearbeiten" in Konten: the banks in this order; `NO_BANK_KEY` stands for the group "Ohne Bank".
 * Unknown ids are ignored.
 */
export function reorderBanks(db: Db, ids: string[]): void {
	db.transaction((tx) => {
		ids.forEach((id, index) => {
			// same connection, so this is part of the transaction
			if (id === NO_BANK_KEY) return setSetting(db, 'no_bank_sort_order', index + 1);
			tx.update(banks)
				.set({ sortOrder: index + 1 })
				.where(eq(banks.id, id))
				.run();
		});
	});
}

/** "Bearbeiten" in Konten: the accounts of one bank (or without bank) in this order. */
export function reorderAccounts(db: Db, ids: string[]): void {
	db.transaction((tx) => {
		ids.forEach((id, index) => {
			tx.update(accounts)
				.set({ sortOrder: index + 1 })
				.where(and(eq(accounts.id, id), isNull(accounts.deletedAt)))
				.run();
		});
	});
}

export function getAccount(db: Db, id: string): Account | undefined {
	return db
		.select()
		.from(accounts)
		.where(and(eq(accounts.id, id), isNull(accounts.deletedAt)))
		.get();
}

export function hasAccounts(db: Db): boolean {
	return (
		db
			.select({ id: accounts.id })
			.from(accounts)
			.where(isNull(accounts.deletedAt))
			.limit(1)
			.get() !== undefined
	);
}

export function createAccount(db: Db, input: AccountInput): string {
	const id = uuidv7();
	const max = db
		.select({ max: sql<number>`coalesce(max(${accounts.sortOrder}), 0)` })
		.from(accounts)
		.get();
	db.insert(accounts)
		.values({ id, ...input, sortOrder: (max?.max ?? 0) + 1 })
		.run();
	markSnapshotsDirty();
	return id;
}

export function updateAccount(db: Db, id: string, input: AccountInput): void {
	db.update(accounts).set(input).where(eq(accounts.id, id)).run();
	markSnapshotsDirty();
}

/** Archived accounts disappear from selections but stay in the history and in the net worth. */
export function setAccountArchived(db: Db, id: string, archived: boolean): void {
	db.update(accounts)
		.set({ archivedAt: archived ? new Date().toISOString() : null })
		.where(eq(accounts.id, id))
		.run();
}

/** Why an account cannot be deleted (something still belongs to it), or null. */
function reasonToKeep(db: Db, id: string): string | null {
	const booking = db
		.select({ id: transactions.id })
		.from(transactions)
		.where(and(eq(transactions.accountId, id), isNull(transactions.deletedAt)))
		.limit(1)
		.get();
	if (booking) return t.hasBookings;
	const trade = db
		.select({ id: trades.id })
		.from(trades)
		.where(and(eq(trades.accountId, id), isNull(trades.deletedAt)))
		.limit(1)
		.get();
	if (trade) return t.hasTrades;
	const plan = db
		.select({ id: savingsPlans.id })
		.from(savingsPlans)
		.where(or(eq(savingsPlans.accountId, id), eq(savingsPlans.fundingAccountId, id)))
		.limit(1)
		.get();
	if (plan) return t.usedByPlan;
	const order = db
		.select({ name: recurring.name })
		.from(recurring)
		.where(or(eq(recurring.accountId, id), eq(recurring.toAccountId, id)))
		.limit(1)
		.get();
	if (order) return t.usedByOrder(order.name);
	const card = db
		.select({ name: accounts.name })
		.from(accounts)
		.where(and(eq(accounts.settlementAccountId, id), isNull(accounts.deletedAt)))
		.limit(1)
		.get();
	if (card) return t.usedByCard(card.name);
	return null;
}

/** Deleting is only possible while nothing belongs to the account; otherwise archive. */
export function deleteAccount(db: Db, id: string): void {
	const reason = reasonToKeep(db, id);
	if (reason) throw new AccountError(reason);
	db.update(accounts).set({ deletedAt: new Date().toISOString() }).where(eq(accounts.id, id)).run();
	markSnapshotsDirty();
}

/**
 * Balance of every account at the end of `asOf`: opening balance + all bookings up to that day.
 * Bookings entered for a later day count from their day on, in the balance as in the history.
 * Assets and loans take their latest valuation instead and add only the bookings after it
 * (e.g. repayments since the remaining debt was last entered). A valuation from before the
 * opening date only counts until then; from that day on the opening value is the newer one.
 * For a depot this is only the settlement balance; positions are added in the net worth service.
 */
export function cashBalances(db: Db, until: string = toIsoDate()): Map<string, Cents> {
	const sumAfter = db.$client.prepare(
		'SELECT coalesce(sum(amount_cents), 0) AS sum FROM transactions WHERE account_id = ? AND deleted_at IS NULL AND date > ? AND date <= ?'
	);
	const latestValuation = db.$client.prepare(
		'SELECT date, value_cents AS valueCents FROM asset_valuations WHERE account_id = ? AND date <= ? ORDER BY date DESC LIMIT 1'
	);
	const result = new Map<string, Cents>();
	for (const account of listAccounts(db, { includeArchived: true })) {
		const valuation =
			account.type === 'asset' || account.type === 'loan'
				? (latestValuation.get(account.id, until) as
						{ date: string; valueCents: number } | undefined)
				: undefined;
		const opened = account.openingDate <= until;
		const replaced = valuation !== undefined && opened && valuation.date < account.openingDate;
		const base =
			valuation && !replaced ? valuation.valueCents : opened ? account.openingBalanceCents : 0;
		const since = replaced ? addDays(account.openingDate, -1) : (valuation?.date ?? '0000-00-00');
		const { sum } = sumAfter.get(account.id, since, until) as { sum: number };
		result.set(account.id, cents(base + sum));
	}
	return result;
}

export type Valuation = typeof assetValuations.$inferSelect;

export function listValuations(db: Db, accountId: string): Valuation[] {
	return db
		.select()
		.from(assetValuations)
		.where(eq(assetValuations.accountId, accountId))
		.orderBy(desc(assetValuations.date))
		.all();
}

/** Records what an asset is worth (or what is left of a loan, as a negative value) on a day. */
export function setValuation(
	db: Db,
	accountId: string,
	date: string,
	valueCents: Cents,
	note: string | null
): void {
	const account = getAccount(db, accountId);
	if (!account || (account.type !== 'asset' && account.type !== 'loan')) {
		throw new AccountError(t.noValuation);
	}
	db.insert(assetValuations)
		.values({ id: uuidv7(), accountId, date, valueCents, note })
		.onConflictDoUpdate({
			target: [assetValuations.accountId, assetValuations.date],
			set: { valueCents, note }
		})
		.run();
	markSnapshotsDirty();
}

export function deleteValuation(db: Db, id: string): void {
	db.delete(assetValuations).where(eq(assetValuations.id, id)).run();
	markSnapshotsDirty();
}

/**
 * "Saldo abgleichen": books the difference between the real balance on `date` and the one
 * calculated for that day as a correction. Returns the difference (0 = balances already
 * matched). On the day of a valuation (asset, loan) the valuation itself is corrected, because
 * it already includes all bookings of its day.
 */
export function reconcileAccount(
	db: Db,
	accountId: string,
	actualCents: Cents,
	date: string
): Cents {
	const account = getAccount(db, accountId);
	if (!account) throw new AccountError(t.missing);
	const current = cashBalances(db, date).get(accountId) ?? cents(0);
	const difference = reconcileDifference(actualCents, current);
	if (difference === 0) return difference;
	const valuation = listValuations(db, accountId).find((entry) => entry.date === date);
	if (valuation && (account.type === 'asset' || account.type === 'loan')) {
		setValuation(db, accountId, date, actualCents, valuation.note);
		return difference;
	}
	const now = new Date().toISOString();
	db.insert(transactions)
		.values({
			id: uuidv7(),
			accountId,
			date,
			amountCents: difference,
			type: 'adjustment',
			categoryId: adjustmentCategory(db).id,
			payee: null,
			note: t.adjusted,
			source: 'manual',
			createdAt: now,
			updatedAt: now
		})
		.run();
	markSnapshotsDirty();
	return difference;
}
