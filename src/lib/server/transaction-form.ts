import { z } from 'zod';
import type { Db } from '#lib/db/client.ts';
import type { SplitLine } from '#lib/domain/transactions.ts';
import { formatCents, parseCents } from '#lib/money/index.ts';
import { toIsoDate } from '#lib/dates.ts';
import { categoryPath, categoryTree } from '#lib/domain/categories.ts';
import { addDays } from '#lib/dates.ts';
import { listAccounts } from './services/accounts.ts';
import { categoryUsage, listCategories } from './services/categories.ts';
import type { TransactionDetail, TransactionInput } from './services/transactions.ts';
import { getSetting } from './settings.ts';
import {
	fieldErrors,
	formObject,
	zDate,
	zId,
	zOptionalId,
	zOptionalText,
	zPositiveCents
} from './forms.ts';
import { t } from '#lib/i18n/bookings/index.ts';

/** The raw strings of the form – sent back when validation fails, so nothing is lost. */
export interface TransactionFormValues {
	id: string;
	type: 'expense' | 'income' | 'transfer';
	accountId: string;
	toAccountId: string;
	date: string;
	amount: string;
	categoryId: string;
	payee: string;
	note: string;
	tags: string;
	splits: { categoryId: string; amount: string }[];
}

const schema = z.object({
	id: zOptionalId,
	type: z.enum(['expense', 'income', 'transfer']),
	accountId: zId,
	toAccountId: zOptionalId,
	date: zDate,
	amount: zPositiveCents,
	categoryId: zOptionalId,
	payee: zOptionalText(120),
	note: zOptionalText(500),
	tags: zOptionalText(300)
});

const list = (value: string | string[] | undefined): string[] =>
	value === undefined ? [] : Array.isArray(value) ? value : [value];

const text = (value: string | string[] | undefined): string =>
	Array.isArray(value) ? (value[0] ?? '') : (value ?? '');

export function parseTransactionForm(
	form: FormData
):
	| { ok: true; input: TransactionInput; values: TransactionFormValues }
	| { ok: false; errors: Record<string, string>; values: TransactionFormValues } {
	const raw = formObject(form);
	const splitCategories = list(raw.splitCategory);
	const splitAmounts = list(raw.splitAmount);
	const rawSplits = splitCategories
		.map((categoryId, index) => ({ categoryId, amount: splitAmounts[index] ?? '' }))
		.filter((split) => split.categoryId !== '' || split.amount.trim() !== '');

	const type = text(raw.type);
	const values: TransactionFormValues = {
		id: text(raw.id),
		type: type === 'income' || type === 'transfer' ? type : 'expense',
		accountId: text(raw.accountId),
		toAccountId: text(raw.toAccountId),
		date: text(raw.date),
		amount: text(raw.amount),
		categoryId: text(raw.categoryId),
		payee: text(raw.payee),
		note: text(raw.note),
		tags: text(raw.tags),
		splits: rawSplits
	};

	const parsed = schema.safeParse({ ...raw, type: values.type });
	const errors = parsed.success ? {} : fieldErrors(parsed.error);

	const splits: SplitLine[] = [];
	if (values.type !== 'transfer') {
		for (const split of rawSplits) {
			const amount = parseCents(split.amount);
			if (!split.categoryId || amount === null) {
				errors.splits = t.partIncomplete;
				break;
			}
			splits.push({ categoryId: split.categoryId, amountCents: amount });
		}
	}

	if (!parsed.success || Object.keys(errors).length > 0) return { ok: false, errors, values };
	const data = parsed.data;
	return {
		ok: true,
		values,
		input: {
			id: data.id,
			type: data.type,
			accountId: data.accountId,
			toAccountId: data.toAccountId,
			date: data.date,
			amountCents: data.amount,
			categoryId: data.categoryId,
			payee: data.payee,
			note: data.note,
			tags: data.tags ? data.tags.split(',') : [],
			splits
		}
	};
}

export function valuesFromTransaction(detail: TransactionDetail): TransactionFormValues {
	return {
		id: detail.id,
		type: detail.type === 'adjustment' ? 'expense' : detail.type,
		accountId: detail.accountId,
		toAccountId: detail.toAccountId ?? '',
		date: detail.date,
		amount: formatCents(detail.amountCents, { symbol: false }),
		categoryId: detail.categoryId ?? '',
		payee: detail.payee ?? '',
		note: detail.note ?? '',
		tags: detail.tags.join(', '),
		splits: detail.splits.map((split) => ({
			categoryId: split.categoryId,
			amount: formatCents(split.amountCents, { symbol: false })
		}))
	};
}

export function emptyTransactionValues(db: Db): TransactionFormValues {
	const accounts = listAccounts(db);
	const preferred = getSetting(db, 'default_account_id');
	const account =
		accounts.find((a) => a.id === preferred) ??
		accounts.find((a) => a.type === 'checking') ??
		accounts[0];
	return {
		id: '',
		type: 'expense',
		accountId: account?.id ?? '',
		toAccountId: '',
		date: toIsoDate(),
		amount: '',
		categoryId: '',
		payee: '',
		note: '',
		tags: '',
		splits: []
	};
}

export interface FormCategory {
	id: string;
	name: string;
	path: string;
	kind: 'income' | 'expense';
	color: string;
	icon: string;
}

/** Accounts and categories for the form; categories used most in the last 90 days come first. */
export function transactionFormOptions(db: Db) {
	const all = listCategories(db);
	const usage = categoryUsage(db, addDays(toIsoDate(), -90));
	// Base order: each parent followed by its children.
	const ordered = categoryTree(all).flatMap((node) => [node.category, ...node.children]);
	const categories: FormCategory[] = ordered
		.filter((category) => category.kind !== 'system')
		.map((category, index) => ({ category, index }))
		.sort(
			(a, b) =>
				(usage.get(b.category.id) ?? 0) - (usage.get(a.category.id) ?? 0) || a.index - b.index
		)
		.map(({ category }) => ({
			id: category.id,
			name: category.name,
			path: categoryPath(category, all),
			kind: category.kind as 'income' | 'expense',
			color: category.color,
			icon: category.icon
		}));
	return {
		accounts: listAccounts(db).map((account) => ({ id: account.id, name: account.name })),
		categories
	};
}
