import { error, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { t } from '#lib/i18n/assets/index.ts';
import { isUuid } from '#lib/ids.ts';
import { getDb } from '#lib/server/db.ts';
import {
	fieldErrors,
	formFailure,
	formObject,
	zOptionalDate,
	zPositiveCents,
	zText
} from '#lib/server/forms.ts';
import { listAccounts } from '#lib/server/services/accounts.ts';
import { createGoal, deleteGoal, getGoal, updateGoal } from '#lib/server/services/goals.ts';
import type { Actions, PageServerLoad } from './$types';

const schema = z.object({
	name: zText('name', 60),
	target: zPositiveCents,
	targetDate: zOptionalDate
});

export const load: PageServerLoad = ({ params }) => {
	const db = getDb();
	const accounts = listAccounts(db).map((a) => ({ id: a.id, name: a.name }));
	if (params.id === 'neu') return { goal: null, accounts };
	const goal = getGoal(db, params.id);
	if (!goal) error(404, t.goalMissing);
	return { goal, accounts };
};

export const actions: Actions = {
	save: async ({ request, params }) => {
		const raw = formObject(await request.formData());
		const parsed = schema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		const selected =
			raw.accountIds === undefined
				? []
				: Array.isArray(raw.accountIds)
					? raw.accountIds
					: [raw.accountIds];
		const input = {
			name: parsed.data.name,
			targetCents: parsed.data.target,
			targetDate: parsed.data.targetDate,
			accountIds: selected.filter((id) => isUuid(id))
		};
		if (params.id === 'neu') createGoal(getDb(), input);
		else updateGoal(getDb(), params.id, input);
		redirect(303, '/vermoegen?ok');
	},
	delete: ({ params }) => {
		deleteGoal(getDb(), params.id);
		redirect(303, '/vermoegen?ok');
	}
};
