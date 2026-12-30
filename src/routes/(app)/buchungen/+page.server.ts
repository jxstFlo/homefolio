import { fail, redirect } from '@sveltejs/kit';
import { amountRange, dateRange } from '#lib/domain/booking-filters.ts';
import { categoryPath } from '#lib/domain/categories.ts';
import { toIsoDate } from '#lib/dates.ts';
import { groupByDay } from '#lib/domain/transactions.ts';
import { isUuid } from '#lib/ids.ts';
import { cents, formatCents } from '#lib/money/index.ts';
import { getDb } from '#lib/server/db.ts';
import { listAccounts } from '#lib/server/services/accounts.ts';
import { availableOnDays, upcomingDays } from '#lib/server/services/available.ts';
import { listCategories } from '#lib/server/services/categories.ts';
import {
	dayTotal,
	listTags,
	listTransactions,
	restoreTransaction,
	type TransactionFilters
} from '#lib/server/services/transactions.ts';
import {
	dismissWalletPayment,
	listOpenWalletPayments,
	restoreWalletPayment
} from '#lib/server/services/wallet-payments.ts';
import type { Actions, PageServerLoad } from './$types';

const TYPES = ['expense', 'income', 'transfer', 'adjustment'] as const;
const PAGE_SIZE = 100;
const amountText = (value: number | undefined) =>
	value === undefined ? '' : formatCents(cents(value), { symbol: false });

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const param = (name: string) => url.searchParams.get(name)?.trim() || undefined;

	const type = param('art');
	const filters: TransactionFilters = {
		q: param('q'),
		accountId: isUuid(param('konto')) ? param('konto') : undefined,
		categoryId: isUuid(param('kategorie')) ? param('kategorie') : undefined,
		type: TYPES.find((t) => t === type),
		tag: param('tag'),
		...dateRange(param('von'), param('bis')),
		...amountRange(param('min'), param('max'))
	};
	const limit = Math.min(Math.max(Number(param('anzahl')) || PAGE_SIZE, PAGE_SIZE), 2000);
	const today = toIsoDate();
	const active = Object.entries(filters)
		.filter(([, value]) => value !== undefined)
		.map(([key]) => key);
	// Without a filter (or for one account) the later days are on their own above today, together
	// with what is planned. Any other filter searches all bookings in one list.
	const complete = active.every((key) => key === 'accountId');
	const upcoming = complete ? upcomingDays(db, filters.accountId ?? null, today) : [];
	const { rows, hasMore } = listTransactions(
		db,
		complete ? { ...filters, to: today } : filters,
		limit
	);

	const groups = groupByDay(rows);
	// Next to a selection of bookings ("Lebensmittel") the money of the day would be confusing.
	const { word, availableOn } = active.every((key) => ['accountId', 'from', 'to'].includes(key))
		? availableOnDays(
				db,
				filters.accountId ?? null,
				groups.map((group) => group.date).filter((date) => date <= today)
			)
		: { word: null, availableOn: {} };
	// the oldest day may go on beyond the loaded bookings
	const oldest = groups.at(-1);
	if (hasMore && oldest) oldest.sumCents = dayTotal(db, filters, oldest.date);

	const allCategories = listCategories(db, { includeArchived: true });
	const more = new URLSearchParams(url.searchParams);
	more.set('anzahl', String(limit + PAGE_SIZE));
	more.delete('ok');
	more.delete('geloescht');

	const deleted = param('geloescht');
	return {
		groups: groups.map((group) => ({
			...group,
			availableCents: availableOn[group.date] ?? null
		})),
		/** Payments with the phone that wait for the user – not next to a search or filter. */
		payments: active.length === 0 ? listOpenWalletPayments(db) : [],
		upcoming,
		word,
		count: rows.length,
		hasMore,
		moreHref: `/buchungen?${more}`,
		filtered: active.length > 0,
		filters: {
			q: filters.q ?? '',
			konto: filters.accountId ?? '',
			kategorie: filters.categoryId ?? '',
			art: filters.type ?? '',
			von: filters.from ?? '',
			bis: filters.to ?? '',
			tag: filters.tag ?? '',
			min: amountText(filters.minCents),
			max: amountText(filters.maxCents)
		},
		accounts: listAccounts(db, { includeArchived: true }).map((a) => ({ id: a.id, name: a.name })),
		categories: allCategories
			.filter((c) => c.kind !== 'system')
			.map((c) => ({ id: c.id, path: categoryPath(c, allCategories) }))
			.sort((a, b) => a.path.localeCompare(b.path, 'de')),
		tags: listTags(db).map((tag) => tag.name),
		ok: param('ok') ?? null,
		deletedId: deleted && isUuid(deleted) ? deleted : null
	};
};

export const actions: Actions = {
	restore: async ({ request }) => {
		const id = (await request.formData()).get('id');
		if (isUuid(id)) restoreTransaction(getDb(), id);
		redirect(303, '/buchungen?ok=wiederhergestellt');
	},
	dismissPayment: async ({ request }) => {
		const id = (await request.formData()).get('id');
		if (!isUuid(id)) return fail(400);
		dismissWalletPayment(getDb(), id);
	},
	restorePayment: async ({ request }) => {
		const id = (await request.formData()).get('id');
		if (!isUuid(id)) return fail(400);
		restoreWalletPayment(getDb(), id);
	}
};
