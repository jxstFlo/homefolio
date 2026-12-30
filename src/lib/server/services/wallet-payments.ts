// Payments with the phone ("Handyzahlungen"): the Shortcuts app of the iPhone sends its list of
// payments, this module books every new one exactly once. What it cannot decide for sure waits in
// the app ("Zahlungen prüfen") – nothing is dropped silently and nothing is guessed.
import { createHash } from 'node:crypto';
import { and, desc, eq, inArray, isNull, notExists, notInArray, sql } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { transactions, walletPayments, type WalletIssue } from '#lib/db/schema.ts';
import { addDays, toIsoDate } from '#lib/dates.ts';
import {
	containsName,
	parseWalletAmount,
	parseWalletLines,
	secondsBetween,
	startsWithName,
	type WalletLine
} from '#lib/domain/wallet.ts';
import { uuidv7From } from '#lib/ids.ts';
import type { Cents } from '#lib/money/index.ts';
import { getSetting } from '../settings.ts';
import { listAccounts, listBanks, type Account } from './accounts.ts';
import { listCategories } from './categories.ts';
import { createTransaction, payeeStats, type TransactionInput } from './transactions.ts';

type Payment = typeof walletPayments.$inferSelect;

/** The same card, shop and amount again within this time: probably declined and tried again. */
const REPEAT_SECONDS = 5 * 60;

/**
 * The id follows from the line itself: however often and in whatever order the iPhone sends its
 * list, a payment keeps its id. `createTransaction` books an id only once.
 */
function paymentId(line: WalletLine): string {
	const time = line.paidAt ? Date.parse(`${line.paidAt.slice(0, 10)}T00:00:00Z`) : 0;
	const hash = createHash('sha256').update(`${line.raw}\n${line.occurrence}`).digest();
	return uuidv7From(Math.max(0, time), hash);
}

/** Payments without a booking that were not dismissed. */
const isOpen = (db: Db) =>
	and(
		isNull(walletPayments.dismissedAt),
		notExists(
			db
				.select({ one: sql`1` })
				.from(transactions)
				.where(eq(transactions.id, walletPayments.id))
		)
	);

/**
 * Account of a card: the one of its latest booking (so the app learns from every correction), else
 * the account whose name or bank fits the name of the card, else the only one there is. null = ask.
 */
function accountForCard(db: Db, card: string): Account | null {
	const accounts = listAccounts(db);
	if (!card) {
		const preferred = getSetting(db, 'default_account_id');
		const account = accounts.find((a) => a.id === preferred);
		if (account) return account;
	} else {
		const latest = db
			.select({ accountId: transactions.accountId })
			.from(walletPayments)
			.innerJoin(transactions, eq(transactions.id, walletPayments.id))
			.where(
				and(
					eq(walletPayments.card, card),
					eq(transactions.type, 'expense'),
					isNull(transactions.deletedAt)
				)
			)
			.orderBy(desc(transactions.date), desc(transactions.createdAt))
			.get();
		const learned = accounts.find((a) => a.id === latest?.accountId);
		if (learned) return learned;
	}
	const payable = accounts.filter((a) => a.type === 'checking' || a.type === 'credit_card');
	const banks = new Map(listBanks(db).map((bank) => [bank.id, bank.name]));
	const byName = payable.filter((a) => containsName(card, a.name) || containsName(a.name, card));
	const byBank = payable.filter((a) => containsName(card, banks.get(a.bankId ?? '') ?? ''));
	for (const found of [byName, byBank, payable]) if (found.length === 1) return found[0];
	return null;
}

/**
 * Payee and category of a shop: as in the latest booking of the same shop (renamed or sorted
 * differently by hand counts from then on), else like a known payee with this name.
 */
function payeeForMerchant(
	db: Db,
	merchant: string
): { payee: string | null; categoryId: string | null } {
	if (!merchant) return { payee: null, categoryId: null };
	const categories = new Set(
		listCategories(db)
			.filter((category) => category.kind === 'expense')
			.map((category) => category.id)
	);
	const usable = (id: string | null) => (id && categories.has(id) ? id : null);

	const latest = db
		.select({ payee: transactions.payee, categoryId: transactions.categoryId })
		.from(walletPayments)
		.innerJoin(transactions, eq(transactions.id, walletPayments.id))
		.where(
			and(
				eq(walletPayments.merchant, merchant),
				eq(transactions.type, 'expense'),
				isNull(transactions.deletedAt)
			)
		)
		.orderBy(desc(transactions.date), desc(transactions.createdAt))
		.get();
	const payee = latest?.payee ?? merchant;
	if (usable(latest?.categoryId ?? null)) return { payee, categoryId: latest!.categoryId };

	const known = payeeStats(db).filter((stat) => stat.type === 'expense' && usable(stat.categoryId));
	const same = known.find(
		(stat) => stat.payee.toLocaleLowerCase('de') === payee.toLocaleLowerCase('de')
	);
	// "REWE SAGT DANKE 4711": the category of "Rewe", the longest name wins
	const similar = known
		.filter((stat) => startsWithName(payee, stat.payee))
		.sort((a, b) => b.payee.length - a.payee.length || b.count - a.count)[0];
	return {
		payee: latest ? payee : (same?.payee ?? payee),
		categoryId: (same ?? similar)?.categoryId ?? null
	};
}

/** Was this payment probably reported or entered before? Then the app asks. */
function looksDouble(db: Db, payment: Payment, accountId: string, date: string): boolean {
	// declined at the till and tried again: Apple reports both
	const repeated = db
		.select({ id: walletPayments.id, paidAt: walletPayments.paidAt })
		.from(walletPayments)
		.where(
			and(
				eq(walletPayments.card, payment.card),
				eq(walletPayments.merchant, payment.merchant),
				eq(walletPayments.amountCents, payment.amountCents!),
				isNull(walletPayments.dismissedAt),
				sql`${walletPayments.id} != ${payment.id}`
			)
		)
		.all()
		.some((other) => {
			if (!other.paidAt || !payment.paidAt) return false;
			const seconds = secondsBetween(other.paidAt, payment.paidAt);
			// without a time of day only the date can be compared
			if (seconds === null) return other.paidAt.slice(0, 10) === payment.paidAt.slice(0, 10);
			return seconds <= REPEAT_SECONDS;
		});
	if (repeated) return true;
	// already entered by hand on the same day
	return (
		db
			.select({ id: transactions.id })
			.from(transactions)
			.where(
				and(
					eq(transactions.accountId, accountId),
					eq(transactions.date, date),
					eq(transactions.type, 'expense'),
					eq(transactions.amountCents, -payment.amountCents! as Cents),
					inArray(transactions.source, ['manual', 'quick', 'offline', 'template']),
					isNull(transactions.deletedAt),
					notInArray(transactions.id, db.select({ id: walletPayments.id }).from(walletPayments))
				)
			)
			.get() !== undefined
	);
}

/** Books a payment or says why the app has to ask. */
function tryToBook(db: Db, payment: Payment, now: Date): TransactionInput | WalletIssue {
	if (payment.amountCents === null) return payment.issue === 'currency' ? 'currency' : 'amount';
	const date = payment.paidAt?.slice(0, 10);
	if (!date || date > addDays(toIsoDate(now), 1)) return 'date';
	const account = accountForCard(db, payment.card);
	if (!account) return 'card';
	if (looksDouble(db, payment, account.id, date)) return 'double';
	const input: TransactionInput = {
		id: payment.id,
		type: 'expense',
		accountId: account.id,
		date,
		amountCents: payment.amountCents,
		...payeeForMerchant(db, payment.merchant),
		source: 'quick'
	};
	createTransaction(db, input, now);
	return input;
}

export interface WalletResult {
	booked: TransactionInput[];
	/** New payments that wait for the user. */
	waiting: number;
}

/** Takes the list of the iPhone and books what is new. Known payments are skipped. */
export function receiveWalletPayments(db: Db, text: string, now: Date = new Date()): WalletResult {
	const result: WalletResult = { booked: [], waiting: 0 };
	const lines = parseWalletLines(text).map((line) => ({ ...line, id: paymentId(line) }));
	const known = new Set(
		db
			.select({ id: walletPayments.id })
			.from(walletPayments)
			.all()
			.map((row) => row.id)
	);
	for (const line of lines) {
		if (known.has(line.id)) continue;
		db.transaction(() => {
			const amount = parseWalletAmount(line.amountText);
			const payment: Payment = {
				id: line.id,
				paidAt: line.paidAt,
				amountText: line.amountText,
				amountCents: amount.cents,
				card: line.card,
				merchant: line.merchant,
				issue: amount.currency ? 'currency' : null,
				dismissedAt: null,
				createdAt: now.toISOString()
			};
			db.insert(walletPayments).values(payment).run();
			const outcome = tryToBook(db, payment, now);
			if (typeof outcome === 'object') {
				result.booked.push(outcome);
				return;
			}
			db.update(walletPayments)
				.set({ issue: outcome })
				.where(eq(walletPayments.id, payment.id))
				.run();
			result.waiting++;
		});
	}
	return result;
}

/**
 * After the user has booked a waiting payment: the app now knows the account of its card, so other
 * payments that only waited for this are booked too.
 */
export function afterWalletBooking(db: Db, transactionId: string, now: Date = new Date()): void {
	const payment = db
		.select()
		.from(walletPayments)
		.where(eq(walletPayments.id, transactionId))
		.get();
	if (!payment?.card) return;
	const waiting = db
		.select()
		.from(walletPayments)
		.where(and(eq(walletPayments.card, payment.card), eq(walletPayments.issue, 'card'), isOpen(db)))
		.orderBy(walletPayments.paidAt)
		.all();
	for (const other of waiting) {
		const outcome = tryToBook(db, other, now);
		if (typeof outcome === 'string' && outcome !== other.issue)
			db.update(walletPayments)
				.set({ issue: outcome })
				.where(eq(walletPayments.id, other.id))
				.run();
	}
}

export interface OpenWalletPayment {
	id: string;
	date: string | null;
	amountCents: Cents | null;
	/** As the iPhone wrote it, e.g. "$14.50". */
	amountText: string;
	card: string;
	merchant: string;
	issue: WalletIssue;
}

const toOpen = (row: Payment): OpenWalletPayment => ({
	id: row.id,
	date: row.paidAt?.slice(0, 10) ?? null,
	amountCents: row.amountCents,
	amountText: row.amountText,
	card: row.card,
	merchant: row.merchant,
	issue: row.issue ?? 'amount'
});

/** Payments that wait for the user, newest first. */
export function listOpenWalletPayments(db: Db): OpenWalletPayment[] {
	return db
		.select()
		.from(walletPayments)
		.where(isOpen(db))
		.orderBy(desc(walletPayments.paidAt), desc(walletPayments.createdAt))
		.all()
		.map(toOpen);
}

/** A waiting payment with what the app already knows, to fill the booking form. */
export function openWalletPayment(db: Db, id: string) {
	const row = db
		.select()
		.from(walletPayments)
		.where(and(eq(walletPayments.id, id), isOpen(db)))
		.get();
	if (!row) return undefined;
	return {
		...toOpen(row),
		accountId: accountForCard(db, row.card)?.id ?? null,
		...payeeForMerchant(db, row.merchant)
	};
}

/** "Verwerfen": the payment is not booked and never comes back. */
export function dismissWalletPayment(db: Db, id: string, now: Date = new Date()): void {
	db.update(walletPayments)
		.set({ dismissedAt: now.toISOString() })
		.where(and(eq(walletPayments.id, id), isNull(walletPayments.dismissedAt)))
		.run();
}

export function restoreWalletPayment(db: Db, id: string): void {
	db.update(walletPayments).set({ dismissedAt: null }).where(eq(walletPayments.id, id)).run();
}

/** When the iPhone last reported a new payment (ISO timestamp), for the settings. */
export function lastWalletPaymentAt(db: Db): string | null {
	return (
		db
			.select({ at: sql<string | null>`max(${walletPayments.createdAt})` })
			.from(walletPayments)
			.get()?.at ?? null
	);
}
