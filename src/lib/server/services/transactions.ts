import { and, desc, eq, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import {
	accounts,
	categories,
	recurring,
	tags,
	templates,
	trades,
	transactions,
	transactionSplits,
	transactionTags,
	type TransactionSource
} from '#lib/db/schema.ts';
import {
	signedAmount,
	validateSplits,
	type EntryType,
	type SplitLine
} from '#lib/domain/transactions.ts';
import { isUuid, uuidv7 } from '#lib/ids.ts';
import { cents, type Cents } from '#lib/money/index.ts';
import { rankPayees, type PayeeStat } from '#lib/domain/payees.ts';
import { shownName } from '#lib/domain/categories.ts';
import { categoryWithChildren, listCategories } from './categories.ts';
import { markSnapshotsDirty } from './dirty.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t as formsTexts } from '#lib/i18n/forms/index.ts';
import { t } from '#lib/i18n/bookings/index.ts';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface TransactionInput {
	/** Optional client-generated UUID v7 – sending the same id twice books only once. */
	id?: string | null;
	type: EntryType;
	accountId: string;
	/** Target account of a transfer. */
	toAccountId?: string | null;
	date: string;
	/** Always positive; the type decides the direction. */
	amountCents: Cents;
	categoryId?: string | null;
	payee?: string | null;
	note?: string | null;
	tags?: string[];
	splits?: SplitLine[];
	source?: TransactionSource;
	recurringId?: string | null;
}

export type TransactionErrors = Record<string, string>;

/** Business rules for a booking. Returns an empty object when everything is fine. */
export function validateTransaction(db: Db, input: TransactionInput): TransactionErrors {
	const errors: TransactionErrors = {};
	if (input.id && !isUuid(input.id)) errors.id = commonTexts.badId;
	if (!(input.amountCents > 0)) errors.amount = formsTexts.amountNotPositive;

	const account = db.select().from(accounts).where(eq(accounts.id, input.accountId)).get();
	if (!account || account.deletedAt) errors.accountId = t.accountNeeded;

	if (input.type === 'transfer') {
		const target = input.toAccountId
			? db.select().from(accounts).where(eq(accounts.id, input.toAccountId)).get()
			: undefined;
		if (!target || target.deletedAt) errors.toAccountId = t.targetNeeded;
		else if (target.id === input.accountId) {
			errors.toAccountId = t.sameAccounts;
		}
		return errors;
	}

	const splits = input.splits ?? [];
	const categoryIds =
		splits.length > 0
			? splits.map((s) => s.categoryId)
			: input.categoryId
				? [input.categoryId]
				: [];
	if (categoryIds.length > 0) {
		const found = db.select().from(categories).where(inArray(categories.id, categoryIds)).all();
		const byId = new Map(found.map((category) => [category.id, category]));
		for (const id of categoryIds) {
			const category = byId.get(id);
			if (!category) errors.categoryId = t.categoryGone;
			else if (category.kind !== input.type) {
				errors.categoryId =
					input.type === 'expense' ? t.expenseCategoryNeeded : t.incomeCategoryNeeded;
			}
		}
	}
	if (splits.length > 0) {
		const splitError = validateSplits(input.amountCents, splits);
		if (splitError) errors.splits = splitError;
	}
	return errors;
}

export class TransactionValidationError extends Error {
	readonly errors: TransactionErrors;
	constructor(errors: TransactionErrors) {
		super(Object.values(errors)[0] ?? t.invalid);
		this.errors = errors;
	}
}

function normalizeTags(names: readonly string[] | undefined): string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const raw of names ?? []) {
		const name = raw.trim().replace(/^#/, '').slice(0, 40);
		const key = name.toLocaleLowerCase('de');
		if (name && !seen.has(key)) {
			seen.add(key);
			result.push(name);
		}
	}
	return result;
}

function writeDetails(tx: Tx, transactionId: string, input: TransactionInput): void {
	tx.delete(transactionSplits).where(eq(transactionSplits.transactionId, transactionId)).run();
	tx.delete(transactionTags).where(eq(transactionTags.transactionId, transactionId)).run();

	if (input.type !== 'transfer') {
		for (const split of input.splits ?? []) {
			tx.insert(transactionSplits)
				.values({
					id: uuidv7(),
					transactionId,
					categoryId: split.categoryId,
					amountCents: signedAmount(input.type, split.amountCents)
				})
				.run();
		}
	}
	for (const name of normalizeTags(input.tags)) {
		const existing = tx
			.select()
			.from(tags)
			.where(sql`lower(${tags.name}) = ${name.toLocaleLowerCase('de')}`)
			.get();
		const tagId = existing?.id ?? uuidv7();
		if (!existing) tx.insert(tags).values({ id: tagId, name }).run();
		tx.insert(transactionTags).values({ transactionId, tagId }).run();
	}
}

function mainRow(input: TransactionInput, now: string) {
	const isSplit = input.type !== 'transfer' && (input.splits?.length ?? 0) > 0;
	return {
		accountId: input.accountId,
		date: input.date,
		amountCents: signedAmount(input.type, input.amountCents),
		type: input.type,
		categoryId: input.type === 'transfer' || isSplit ? null : (input.categoryId ?? null),
		payee: input.payee?.trim() || null,
		note: input.note?.trim() || null,
		updatedAt: now
	};
}

/**
 * Books a transaction. Idempotent: if a booking with the given id already exists, nothing
 * happens and `created` is false (offline queue and double taps never book twice).
 * A transfer creates two rows that share a `transferGroupId`.
 */
export function createTransaction(
	db: Db,
	input: TransactionInput,
	now: Date = new Date()
): { id: string; created: boolean } {
	const id = input.id || uuidv7(now.getTime());
	if (db.select({ id: transactions.id }).from(transactions).where(eq(transactions.id, id)).get()) {
		return { id, created: false };
	}
	const errors = validateTransaction(db, input);
	if (Object.keys(errors).length > 0) throw new TransactionValidationError(errors);

	const timestamp = now.toISOString();
	const source = input.source ?? 'manual';
	db.transaction((tx) => {
		const transferGroupId = input.type === 'transfer' ? uuidv7(now.getTime()) : null;
		tx.insert(transactions)
			.values({
				id,
				...mainRow(input, timestamp),
				transferGroupId,
				recurringId: input.recurringId ?? null,
				source,
				createdAt: timestamp
			})
			.run();
		if (input.type === 'transfer') {
			tx.insert(transactions)
				.values({
					id: uuidv7(now.getTime()),
					...mainRow(input, timestamp),
					accountId: input.toAccountId!,
					amountCents: cents(Math.abs(input.amountCents)),
					transferGroupId,
					recurringId: input.recurringId ?? null,
					source,
					createdAt: timestamp
				})
				.run();
		}
		writeDetails(tx, id, input);
	});
	markSnapshotsDirty();
	return { id, created: true };
}

function partnerOf(db: Db | Tx, row: { id: string; transferGroupId: string | null }) {
	if (!row.transferGroupId) return undefined;
	return db
		.select()
		.from(transactions)
		.where(and(eq(transactions.transferGroupId, row.transferGroupId), ne(transactions.id, row.id)))
		.get();
}

export function updateTransaction(
	db: Db,
	id: string,
	input: TransactionInput,
	now: Date = new Date()
): void {
	const existing = db.select().from(transactions).where(eq(transactions.id, id)).get();
	if (!existing || existing.deletedAt)
		throw new TransactionValidationError({ id: t.bookingMissing });
	const errors = validateTransaction(db, { ...input, id });
	if (Object.keys(errors).length > 0) throw new TransactionValidationError(errors);

	const timestamp = now.toISOString();
	db.transaction((tx) => {
		const partner = partnerOf(tx, existing);
		const transferGroupId =
			input.type === 'transfer' ? (existing.transferGroupId ?? uuidv7(now.getTime())) : null;
		tx.update(transactions)
			.set({ ...mainRow(input, timestamp), transferGroupId })
			.where(eq(transactions.id, id))
			.run();
		if (input.type === 'transfer') {
			const other = {
				...mainRow(input, timestamp),
				accountId: input.toAccountId!,
				amountCents: cents(Math.abs(input.amountCents)),
				transferGroupId
			};
			if (partner) tx.update(transactions).set(other).where(eq(transactions.id, partner.id)).run();
			else {
				tx.insert(transactions)
					.values({
						id: uuidv7(now.getTime()),
						...other,
						recurringId: existing.recurringId,
						source: existing.source,
						createdAt: timestamp
					})
					.run();
			}
		} else if (partner) {
			tx.delete(transactions).where(eq(transactions.id, partner.id)).run();
		}
		writeDetails(tx, id, input);
	});
	markSnapshotsDirty();
}

function setDeleted(db: Db, id: string, deletedAt: string | null): void {
	const existing = db.select().from(transactions).where(eq(transactions.id, id)).get();
	if (!existing) return;
	db.update(transactions)
		.set({ deletedAt })
		.where(
			existing.transferGroupId
				? eq(transactions.transferGroupId, existing.transferGroupId)
				: eq(transactions.id, id)
		)
		.run();
	markSnapshotsDirty();
}

/** Soft delete (both sides of a transfer). Can be undone with `restoreTransaction`. */
export function deleteTransaction(db: Db, id: string): void {
	setDeleted(db, id, new Date().toISOString());
}

export function restoreTransaction(db: Db, id: string): void {
	setDeleted(db, id, null);
}

export interface TransactionDetail {
	id: string;
	type: EntryType | 'adjustment';
	accountId: string;
	toAccountId: string | null;
	date: string;
	/** Absolute value, as the user typed it. */
	amountCents: Cents;
	/** Signed value as stored (relevant for corrections). */
	signedAmountCents: Cents;
	categoryId: string | null;
	payee: string | null;
	note: string | null;
	tags: string[];
	splits: SplitLine[];
	source: TransactionSource;
	recurringId: string | null;
	/** Set when the booking is the cash side of a depot transaction. */
	tradeId: string | null;
}

/**
 * Loads a booking for editing. For a transfer the outgoing side is the "main" row;
 * asking for the incoming side returns the outgoing one.
 */
export function getTransaction(db: Db, id: string): TransactionDetail | undefined {
	let row = db
		.select()
		.from(transactions)
		.where(and(eq(transactions.id, id), isNull(transactions.deletedAt)))
		.get();
	if (!row) return undefined;
	let partner = partnerOf(db, row);
	if (row.type === 'transfer' && partner && row.amountCents > 0) {
		[row, partner] = [partner, row];
	}
	const splits = db
		.select()
		.from(transactionSplits)
		.where(eq(transactionSplits.transactionId, row.id))
		.all();
	const tagRows = db
		.select({ name: tags.name })
		.from(transactionTags)
		.innerJoin(tags, eq(tags.id, transactionTags.tagId))
		.where(eq(transactionTags.transactionId, row.id))
		.orderBy(tags.name)
		.all();
	const trade = db
		.select({ id: trades.id })
		.from(trades)
		.where(and(eq(trades.cashTransactionId, row.id), isNull(trades.deletedAt)))
		.get();
	return {
		id: row.id,
		type: row.type,
		accountId: row.accountId,
		toAccountId: partner?.accountId ?? null,
		date: row.date,
		amountCents: cents(Math.abs(row.amountCents)),
		signedAmountCents: row.amountCents,
		categoryId: row.categoryId,
		payee: row.payee,
		note: row.note,
		tags: tagRows.map((tag) => tag.name),
		splits: splits.map((split) => ({
			categoryId: split.categoryId,
			amountCents: cents(Math.abs(split.amountCents))
		})),
		source: row.source,
		recurringId: row.recurringId,
		tradeId: trade?.id ?? null
	};
}

export interface TransactionFilters {
	q?: string;
	accountId?: string;
	categoryId?: string;
	type?: 'expense' | 'income' | 'transfer' | 'adjustment';
	from?: string;
	to?: string;
	tag?: string;
	minCents?: number;
	maxCents?: number;
}

export interface TransactionRow {
	id: string;
	date: string;
	type: 'expense' | 'income' | 'transfer' | 'adjustment';
	amountCents: Cents;
	accountId: string;
	accountName: string;
	/** For transfers: the account on the other side. */
	counterAccountName: string | null;
	categoryName: string | null;
	categoryColor: string | null;
	categoryIcon: string | null;
	payee: string | null;
	note: string | null;
	isSplit: boolean;
	tags: string[];
}

function filterConditions(db: Db, filters: TransactionFilters): SQL[] {
	const conditions: SQL[] = [isNull(transactions.deletedAt)];
	if (filters.accountId) conditions.push(eq(transactions.accountId, filters.accountId));
	else {
		// Without an account filter a transfer is shown once (its outgoing side).
		conditions.push(
			sql`not (${transactions.type} = 'transfer' and ${transactions.amountCents} > 0 and ${transactions.transferGroupId} is not null)`
		);
	}
	if (filters.type) conditions.push(eq(transactions.type, filters.type));
	if (filters.from) conditions.push(sql`${transactions.date} >= ${filters.from}`);
	if (filters.to) conditions.push(sql`${transactions.date} <= ${filters.to}`);
	if (filters.minCents !== undefined)
		conditions.push(sql`abs(${transactions.amountCents}) >= ${filters.minCents}`);
	if (filters.maxCents !== undefined)
		conditions.push(sql`abs(${transactions.amountCents}) <= ${filters.maxCents}`);
	if (filters.categoryId) {
		const ids = categoryWithChildren(db, filters.categoryId);
		conditions.push(
			sql`(${inArray(transactions.categoryId, ids)} or exists (select 1 from ${transactionSplits} where ${transactionSplits.transactionId} = ${transactions.id} and ${inArray(transactionSplits.categoryId, ids)}))`
		);
	}
	if (filters.tag) {
		conditions.push(
			sql`exists (select 1 from ${transactionTags} inner join ${tags} on ${tags.id} = ${transactionTags.tagId} where ${transactionTags.transactionId} = ${transactions.id} and lower(${tags.name}) = ${filters.tag.toLocaleLowerCase('de')})`
		);
	}
	const q = filters.q?.trim();
	if (q) {
		// by the name that is shown
		const inCategory = listCategories(db, { includeArchived: true })
			.filter((c) => c.name.toLocaleLowerCase('de').includes(q.toLocaleLowerCase('de')))
			.map((c) => c.id);
		const like = `%${q.replace(/[%_\\]/g, (char) => `\\${char}`)}%`;
		conditions.push(
			sql`(${transactions.payee} like ${like} escape '\\' or ${transactions.note} like ${like} escape '\\' or ${inArray(transactions.categoryId, inCategory)})`
		);
	}
	return conditions;
}

/** Income minus expenses of one day over all bookings that match the filters. */
export function dayTotal(db: Db, filters: TransactionFilters, date: string): Cents {
	const row = db
		.select({ total: sql<number>`coalesce(sum(${transactions.amountCents}), 0)` })
		.from(transactions)
		.where(
			and(
				...filterConditions(db, filters),
				eq(transactions.date, date),
				inArray(transactions.type, ['expense', 'income'])
			)
		)
		.get();
	return cents(row?.total ?? 0);
}

/** Bookings, newest first. Returns one row more than `limit` would allow as `hasMore`. */
export function listTransactions(
	db: Db,
	filters: TransactionFilters = {},
	limit = 100
): { rows: TransactionRow[]; hasMore: boolean } {
	const rows = db
		.select({
			id: transactions.id,
			date: transactions.date,
			type: transactions.type,
			amountCents: transactions.amountCents,
			accountId: transactions.accountId,
			accountName: accounts.name,
			transferGroupId: transactions.transferGroupId,
			categoryName: categories.name,
			categoryDefaultKey: categories.defaultKey,
			categoryColor: categories.color,
			categoryIcon: categories.icon,
			payee: transactions.payee,
			note: transactions.note
		})
		.from(transactions)
		.innerJoin(accounts, eq(accounts.id, transactions.accountId))
		.leftJoin(categories, eq(categories.id, transactions.categoryId))
		.where(and(...filterConditions(db, filters)))
		.orderBy(desc(transactions.date), desc(transactions.createdAt), desc(transactions.id))
		.limit(limit + 1)
		.all();

	const hasMore = rows.length > limit;
	const page = rows.slice(0, limit);
	const ids = page.map((row) => row.id);
	const groupIds = page.map((row) => row.transferGroupId).filter((id): id is string => !!id);

	const counterparts = groupIds.length
		? db
				.select({
					id: transactions.id,
					transferGroupId: transactions.transferGroupId,
					accountName: accounts.name
				})
				.from(transactions)
				.innerJoin(accounts, eq(accounts.id, transactions.accountId))
				.where(inArray(transactions.transferGroupId, groupIds))
				.all()
		: [];
	const splitIds = ids.length
		? new Set(
				db
					.selectDistinct({ id: transactionSplits.transactionId })
					.from(transactionSplits)
					.where(inArray(transactionSplits.transactionId, ids))
					.all()
					.map((row) => row.id)
			)
		: new Set<string>();
	const tagRows = ids.length
		? db
				.select({ transactionId: transactionTags.transactionId, name: tags.name })
				.from(transactionTags)
				.innerJoin(tags, eq(tags.id, transactionTags.tagId))
				.where(inArray(transactionTags.transactionId, ids))
				.orderBy(tags.name)
				.all()
		: [];

	return {
		hasMore,
		rows: page.map((row) => ({
			id: row.id,
			date: row.date,
			type: row.type,
			amountCents: row.amountCents,
			accountId: row.accountId,
			accountName: row.accountName,
			counterAccountName:
				counterparts.find((c) => c.transferGroupId === row.transferGroupId && c.id !== row.id)
					?.accountName ?? null,
			categoryName:
				row.categoryName &&
				shownName({ name: row.categoryName, defaultKey: row.categoryDefaultKey }),
			categoryColor: row.categoryColor,
			categoryIcon: row.categoryIcon,
			payee: row.payee,
			note: row.note,
			isSplit: splitIds.has(row.id),
			tags: tagRows.filter((tag) => tag.transactionId === row.id).map((tag) => tag.name)
		}))
	};
}

/**
 * One entry per payee (case-insensitive): number of bookings, last use and the category and
 * amount of the latest booking. The booking form loads this list once and ranks it while typing
 * (`rankPayees` in src/lib/domain/payees.ts). Uses the payee index; one pass over the bookings.
 */
export function payeeStats(db: Db): PayeeStat[] {
	const rows = db
		.select({
			payee: transactions.payee,
			type: transactions.type,
			categoryId: transactions.categoryId,
			amountCents: transactions.amountCents,
			date: transactions.date,
			createdAt: transactions.createdAt
		})
		.from(transactions)
		.where(
			and(
				isNull(transactions.deletedAt),
				inArray(transactions.type, ['expense', 'income']),
				sql`${transactions.payee} is not null and trim(${transactions.payee}) != ''`
			)
		)
		.orderBy(desc(transactions.date), desc(transactions.createdAt))
		.all();
	const byKey = new Map<string, PayeeStat>();
	for (const row of rows) {
		const payee = row.payee!.trim();
		const key = payee.toLocaleLowerCase('de');
		const known = byKey.get(key);
		if (known) {
			known.count++;
			continue;
		}
		// rows come newest first, so the first one per payee is the latest booking
		byKey.set(key, {
			payee,
			count: 1,
			lastDate: row.date,
			lastCreatedAt: row.createdAt,
			type: row.type as 'expense' | 'income',
			categoryId: row.categoryId,
			lastAmountCents: Math.abs(row.amountCents)
		});
	}
	return [...byKey.values()];
}

/** Ranked suggestions for a typed text (see `rankPayees`). */
export function payeeSuggestions(db: Db, query: string): PayeeStat[] {
	return rankPayees(payeeStats(db), query);
}

export function listTags(db: Db): { id: string; name: string }[] {
	return db.select({ id: tags.id, name: tags.name }).from(tags).orderBy(tags.name).all();
}

/**
 * "Empfänger zusammenführen": every booking (and standing order and template) with one of these
 * payees – in any upper/lower case – gets the payee `into`. Returns the number of bookings changed.
 */
export function mergePayees(db: Db, names: string[], into: string, now = new Date()): number {
	const target = into.trim();
	if (!target) throw new TransactionValidationError({ payee: t.nameNeeded });
	const keys = new Set([...names, target].map((name) => name.trim().toLocaleLowerCase('de')));
	const spellings = (values: (string | null)[]) => [
		...new Set(
			values.filter(
				(value): value is string =>
					value !== null && keys.has(value.trim().toLocaleLowerCase('de')) && value !== target
			)
		)
	];

	return db.transaction((tx) => {
		const bookings = spellings(
			tx
				.selectDistinct({ payee: transactions.payee })
				.from(transactions)
				.where(inArray(transactions.type, ['expense', 'income']))
				.all()
				.map((row) => row.payee)
		);
		let changed = 0;
		if (bookings.length > 0) {
			changed = tx
				.update(transactions)
				.set({ payee: target, updatedAt: now.toISOString() })
				.where(
					and(
						inArray(transactions.payee, bookings),
						inArray(transactions.type, ['expense', 'income']),
						isNull(transactions.deletedAt)
					)
				)
				.run().changes;
		}
		const orders = spellings(
			tx
				.selectDistinct({ payee: recurring.payee })
				.from(recurring)
				.all()
				.map((row) => row.payee)
		);
		if (orders.length > 0)
			tx.update(recurring).set({ payee: target }).where(inArray(recurring.payee, orders)).run();
		const presets = spellings(
			tx
				.selectDistinct({ payee: templates.payee })
				.from(templates)
				.all()
				.map((row) => row.payee)
		);
		if (presets.length > 0)
			tx.update(templates).set({ payee: target }).where(inArray(templates.payee, presets)).run();
		return changed;
	});
}
