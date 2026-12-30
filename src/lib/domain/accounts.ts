import type { AccountType } from '../db/schema.ts';
import { cents, sumCents, type Cents } from '../money/index.ts';
import { t } from '#lib/i18n/accounts/index.ts';
import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
	get checking() {
		return t.giro;
	},
	get savings() {
		return t.instantAccess;
	},
	get fixed_deposit() {
		return t.fixedDeposit;
	},
	get credit_card() {
		return t.creditCard;
	},
	get cash() {
		return t.cash;
	},
	get brokerage() {
		return navigationTexts.portfolio;
	},
	get crypto_wallet() {
		return t.cryptoWallet;
	},
	get asset() {
		return t.asset;
	},
	get loan() {
		return t.loan;
	}
};

/** Balance = opening balance + all bookings. It is always calculated, never stored. */
export function balance(openingBalance: Cents, bookings: Iterable<Cents>): Cents {
	return cents(openingBalance + sumCents(bookings));
}

/**
 * "Saldo abgleichen": the correction that must be booked so that the account shows the
 * real balance from the banking app. Zero means nothing has to be booked.
 */
export function reconcileDifference(actualBalance: Cents, calculatedBalance: Cents): Cents {
	return cents(actualBalance - calculatedBalance);
}

export interface AccountLine {
	id: string;
	bankId: string | null;
	valueCents: Cents;
	includeInNetWorth: boolean;
}

export interface BankGroup<A extends AccountLine, B> {
	bank: B | null;
	accounts: A[];
	totalCents: Cents;
}

/**
 * Groups accounts by bank in the given bank order. Accounts without a bank (cash, assets) form
 * the group "Ohne Bank" at `noBankIndex` (default: last). Bank totals and the net worth only count
 * accounts that are included.
 */
export function groupByBank<A extends AccountLine, B extends { id: string }>(
	banks: B[],
	accounts: A[],
	noBankIndex: number = banks.length
): { groups: BankGroup<A, B>[]; netWorthCents: Cents } {
	const total = (list: A[]) =>
		sumCents(list.filter((account) => account.includeInNetWorth).map((a) => a.valueCents));
	const groups: BankGroup<A, B>[] = banks.map((bank) => {
		const own = accounts.filter((account) => account.bankId === bank.id);
		return { bank, accounts: own, totalCents: total(own) };
	});
	const known = new Set(banks.map((bank) => bank.id));
	const withoutBank = accounts.filter((a) => a.bankId === null || !known.has(a.bankId));
	if (withoutBank.length > 0) {
		const at = Math.max(0, Math.min(noBankIndex, groups.length));
		groups.splice(at, 0, { bank: null, accounts: withoutBank, totalCents: total(withoutBank) });
	}
	return { groups, netWorthCents: total(accounts) };
}

/** Key of the group "Ohne Bank" when the bank order is saved. */
export const NO_BANK_KEY = 'ohne-bank';

interface Sortable {
	id: string;
	name: string;
	sortOrder: number;
}

const byOrder = (a: Sortable, b: Sortable) =>
	a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'de');

/**
 * Where the group "Ohne Bank" stands among the banks (0 = first, banks.length = last).
 * `noBankOrder` uses the scale of `banks.sort_order`; on a tie the bank comes first.
 */
export function noBankIndex(bankList: Sortable[], noBankOrder: number | null): number {
	if (noBankOrder === null) return bankList.length;
	return bankList.filter((bank) => bank.sortOrder <= noBankOrder).length;
}

/**
 * The order the user chose ("Bearbeiten" in Konten): banks and the group "Ohne Bank" in their
 * order, inside each group the accounts in theirs. Used everywhere accounts are listed.
 */
export function orderAccounts<A extends Sortable & { bankId: string | null }>(
	bankList: Sortable[],
	accountList: A[],
	noBankOrder: number | null = null
): A[] {
	const sorted = [...bankList].sort(byOrder);
	const noBank = noBankIndex(sorted, noBankOrder);
	const bankRank = new Map(
		sorted.map((bank, index) => [bank.id, index < noBank ? index : index + 1])
	);
	const rank = (account: A) =>
		account.bankId !== null && bankRank.has(account.bankId)
			? bankRank.get(account.bankId)!
			: noBank;
	return [...accountList].sort((a, b) => rank(a) - rank(b) || byOrder(a, b));
}

/** New sort order after moving one item from `from` to `to` (both indexes in `ids`). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
	const next = [...list];
	if (from < 0 || from >= next.length) return next;
	const [item] = next.splice(from, 1);
	next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
	return next;
}
