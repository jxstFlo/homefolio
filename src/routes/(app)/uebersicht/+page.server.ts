import { redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { monthOf, toIsoDate } from '#lib/dates.ts';
import {
	budgetChoice,
	HOME_BLOCK_LABELS,
	HOME_BLOCKS,
	homeBlocks,
	homeBudgets
} from '#lib/domain/home-layout.ts';
import { getDb } from '#lib/server/db.ts';
import { fieldErrors, formFailure, formObject, zId } from '#lib/server/forms.ts';
import { budgetOverview } from '#lib/server/services/budgets.ts';
import { getSetting, setSetting } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';

function listBudgets() {
	const today = toIsoDate();
	return budgetOverview(getDb(), monthOf(today), today);
}

export const load: PageServerLoad = () => {
	const db = getDb();
	const budgets = listBudgets();
	const chosen = new Set(homeBudgets(budgets, getSetting(db, 'home_budgets')).map((b) => b.id));
	return {
		blocks: homeBlocks(getSetting(db, 'home_layout')).map((block) => ({
			...block,
			label: HOME_BLOCK_LABELS[block.id]
		})),
		budgets: budgets.map((budget) => ({
			id: budget.id,
			name: budget.categoryName,
			chosen: chosen.has(budget.id)
		}))
	};
};

/** Repeated form fields: nothing, one value or several → always a list. */
const list = <T extends z.ZodType>(item: T) =>
	z.preprocess(
		(value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]),
		z.array(item).max(500)
	);

const layoutSchema = z.object({
	order: list(z.enum(HOME_BLOCKS)),
	show: list(z.enum(HOME_BLOCKS)),
	budget: list(zId)
});

export const actions: Actions = {
	default: async ({ request }) => {
		const parsed = layoutSchema.safeParse(formObject(await request.formData()));
		if (!parsed.success) return formFailure(fieldErrors(parsed.error));
		const { order, show, budget } = parsed.data;
		const db = getDb();
		setSetting(db, 'home_layout', {
			order,
			hidden: HOME_BLOCKS.filter((id) => !show.includes(id))
		});
		setSetting(db, 'home_budgets', budgetChoice(listBudgets(), budget));
		redirect(303, '/?ok=1');
	}
};
