import { error, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { formatMonth, isIsoMonth, monthOf, toIsoDate } from '#lib/dates.ts';
import { getDb } from '#lib/server/db.ts';
import {
	fieldErrors,
	formFailure,
	formObject,
	zCheckbox,
	zOptionalCents,
	zPositiveCents
} from '#lib/server/forms.ts';
import { budgetOrders } from '#lib/server/services/budget-orders.ts';
import {
	budgetOverview,
	deleteBudget,
	getBudget,
	setBudgetOverride,
	updateBudget
} from '#lib/server/services/budgets.ts';
import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/budgets/index.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';

const monthFrom = (url: URL) => {
	const param = url.searchParams.get('monat');
	return isIsoMonth(param) ? param : monthOf(toIsoDate());
};

export const load: PageServerLoad = ({ params, url }) => {
	const month = monthFrom(url);
	const status = budgetOverview(getDb(), month, toIsoDate()).find((b) => b.id === params.id);
	if (!status) error(404, t.notFound);
	const { afterChange, ...orders } = budgetOrders(getDb(), status.categoryId, month, toIsoDate());
	return {
		budget: status,
		month,
		monthLabel: formatMonth(month),
		orders: {
			...orders,
			/** The first month with a new amount, if the standing orders alone cost more than the budget. */
			over:
				afterChange && afterChange.cents > status.defaultAmountCents
					? formatMonth(afterChange.month)
					: null
		}
	};
};

const schema = z.object({ amount: zPositiveCents, rollover: zCheckbox });
const overrideSchema = z.object({
	overrideAmount: zOptionalCents.refine((v) => v === null || v >= 0, {
		error: () => commonTexts.notNegative
	})
});

export const actions: Actions = {
	save: async ({ request, params, url }) => {
		const raw = formObject(await request.formData());
		const parsed = schema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		if (!getBudget(getDb(), params.id)) error(404, t.notFound);
		updateBudget(getDb(), params.id, {
			amountCents: parsed.data.amount,
			rollover: parsed.data.rollover
		});
		redirect(303, `/budgets?monat=${monthFrom(url)}&ok`);
	},
	override: async ({ request, params, url }) => {
		const raw = formObject(await request.formData());
		const parsed = overrideSchema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		setBudgetOverride(getDb(), params.id, monthFrom(url), parsed.data.overrideAmount);
		redirect(303, `/budgets?monat=${monthFrom(url)}&ok`);
	},
	delete: ({ params, url }) => {
		deleteBudget(getDb(), params.id);
		redirect(303, `/budgets?monat=${monthFrom(url)}&ok`);
	}
};
