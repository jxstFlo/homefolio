import { redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { formatMonth, isIsoMonth, monthOf, toIsoDate } from '#lib/dates.ts';
import { categoryPath } from '#lib/domain/categories.ts';
import { getDb } from '#lib/server/db.ts';
import {
	fieldErrors,
	formFailure,
	formObject,
	zCheckbox,
	zId,
	zPositiveCents
} from '#lib/server/forms.ts';
import { BudgetError, budgetOverview, createBudget } from '#lib/server/services/budgets.ts';
import { listCategories } from '#lib/server/services/categories.ts';
import type { Actions, PageServerLoad } from './$types';

const monthFrom = (url: URL) => {
	const param = url.searchParams.get('monat');
	return isIsoMonth(param) ? param : monthOf(toIsoDate());
};

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const month = monthFrom(url);
	const used = new Set(budgetOverview(db, month, toIsoDate()).map((b) => b.categoryId));
	const all = listCategories(db);
	return {
		month,
		monthLabel: formatMonth(month),
		categories: all
			.filter((c) => c.kind === 'expense' && !used.has(c.id))
			.map((c) => ({ id: c.id, path: categoryPath(c, all), icon: c.icon, color: c.color }))
			.sort((a, b) => a.path.localeCompare(b.path, 'de'))
	};
};

const schema = z.object({ categoryId: zId, amount: zPositiveCents, rollover: zCheckbox });

export const actions: Actions = {
	create: async ({ request, url }) => {
		const raw = formObject(await request.formData());
		const parsed = schema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		const month = monthFrom(url);
		try {
			createBudget(
				getDb(),
				{
					categoryId: parsed.data.categoryId,
					amountCents: parsed.data.amount,
					rollover: parsed.data.rollover
				},
				month
			);
		} catch (e) {
			if (e instanceof BudgetError) return formFailure({ _form: e.message }, raw);
			throw e;
		}
		redirect(303, `/budgets?monat=${month}&ok`);
	}
};
