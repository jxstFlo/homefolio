import { redirect } from '@sveltejs/kit';
import { toIsoDate } from '#lib/dates.ts';
import { amountOn, amountPerYear, nextAmountChange } from '#lib/domain/amount-changes.ts';
import { INTERVAL_LABELS, monthlyAmount } from '#lib/domain/recurring.ts';
import { isUuid } from '#lib/ids.ts';
import { cents, sumCents } from '#lib/money/index.ts';
import { getDb } from '#lib/server/db.ts';
import { listAccounts } from '#lib/server/services/accounts.ts';
import { listCategories } from '#lib/server/services/categories.ts';
import { listPending, resolvePending } from '#lib/server/services/pending.ts';
import { listRecurring } from '#lib/server/services/recurring.ts';
import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/common/index.ts';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const categories = listCategories(db, { includeArchived: true });
	const accounts = listAccounts(db, { includeArchived: true });
	const today = toIsoDate();
	const orders = listRecurring(db, today);
	const items = orders.map((item) => {
		const category = categories.find((c) => c.id === item.categoryId);
		const parent = category?.parentId
			? categories.find((c) => c.id === category.parentId)
			: category;
		return {
			id: item.id,
			name: item.name,
			type: item.type,
			amountCents: item.amountCents,
			/** The next new amount, if one is planned. */
			planned: item.active ? nextAmountChange(item.amounts, today) : null,
			intervalLabel: INTERVAL_LABELS[item.interval],
			nextDueDate: item.nextDueDate,
			active: item.active,
			isSubscription: item.isSubscription,
			cancelByDate: item.cancelByDate,
			accountName: accounts.find((a) => a.id === item.accountId)?.name ?? '?',
			toAccountName: accounts.find((a) => a.id === item.toAccountId)?.name ?? null,
			categoryName: category?.name ?? null,
			categoryColor: category?.color ?? null,
			categoryIcon: category?.icon ?? null,
			groupName: parent?.name ?? t.noCategory,
			monthlyCents: monthlyAmount(item.amountCents, item.interval),
			yearlyCents: amountPerYear(item.amounts, item, today)
		};
	});

	// Fixed costs: active expenses, summed per (top-level) category.
	const fixed = items.filter((item) => item.active && item.type === 'expense');
	const groups = [...new Set(fixed.map((item) => item.groupName))]
		.map((name) => {
			const own = fixed.filter((item) => item.groupName === name);
			return {
				name,
				monthlyCents: sumCents(own.map((item) => item.monthlyCents)),
				yearlyCents: sumCents(own.map((item) => item.yearlyCents))
			};
		})
		.sort((a, b) => b.yearlyCents - a.yearlyCents);

	// The first planned change: what the fixed costs are per month from that day on.
	const changeDate = fixed.reduce<string | null>(
		(first, { planned }) =>
			planned && (!first || planned.validFrom < first) ? planned.validFrom : first,
		null
	);

	return {
		ok: url.searchParams.has('ok'),
		items,
		pending: listPending(db),
		fixedCosts: {
			groups,
			monthlyCents: sumCents(groups.map((g) => g.monthlyCents)),
			yearlyCents: sumCents(groups.map((g) => g.yearlyCents)),
			planned: changeDate && {
				date: changeDate,
				monthlyCents: sumCents(
					orders
						.filter((item) => item.active && item.type === 'expense')
						.map((item) => monthlyAmount(amountOn(item.amounts, changeDate), item.interval))
				)
			}
		},
		subscriptions: items
			.filter((item) => item.active && item.isSubscription)
			.map((item) => ({
				id: item.id,
				name: item.name,
				monthlyCents: item.monthlyCents,
				cancelByDate: item.cancelByDate
			})),
		zero: cents(0)
	};
};

export const actions: Actions = {
	confirm: async ({ request }) => {
		const id = (await request.formData()).get('id');
		if (isUuid(id)) resolvePending(getDb(), id, true);
		redirect(303, '/dauerauftraege?ok');
	},
	skip: async ({ request }) => {
		const id = (await request.formData()).get('id');
		if (isUuid(id)) resolvePending(getDb(), id, false);
		redirect(303, '/dauerauftraege?ok');
	}
};
