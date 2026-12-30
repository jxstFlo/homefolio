import { error, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { INTERVALS } from '#lib/db/schema.ts';
import { toIsoDate } from '#lib/dates.ts';
import { getDb } from '#lib/server/db.ts';
import {
	fieldErrors,
	formFailure,
	formObject,
	zCheckbox,
	zDate,
	zId,
	zOptionalDate,
	zOptionalId,
	zPositiveCents
} from '#lib/server/forms.ts';
import { listAccounts } from '#lib/server/services/accounts.ts';
import { listSecurities } from '#lib/server/services/portfolio.ts';
import {
	createSavingsPlan,
	deleteSavingsPlan,
	getSavingsPlan,
	runSavingsPlans,
	updateSavingsPlan
} from '#lib/server/services/savings-plans.ts';
import { getSetting } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t as standingOrdersTexts } from '#lib/i18n/standingOrders/index.ts';
import { t as amountsTexts } from '#lib/i18n/amounts/index.ts';

const schema = z
	.object({
		accountId: zId,
		securityId: zId,
		amount: zPositiveCents,
		interval: z.enum(INTERVALS),
		dayOfMonth: z.preprocess(
			(value) => (typeof value === 'string' && value.trim() === '' ? null : Number(value)),
			z
				.number()
				.int()
				.min(1, { error: () => commonTexts.dayOfMonth })
				.max(31, { error: () => commonTexts.dayOfMonth })
				.nullable()
		),
		startDate: zDate,
		endDate: zOptionalDate,
		fundingAccountId: zOptionalId,
		active: zCheckbox
	})
	.refine((data) => !data.endDate || data.endDate >= data.startDate, {
		path: ['endDate'],
		error: () => standingOrdersTexts.endBeforeStart
	});

export const load: PageServerLoad = ({ params }) => {
	const db = getDb();
	const accounts = listAccounts(db);
	const options = {
		today: toIsoDate(),
		depots: accounts
			.filter((a) => a.type === 'brokerage' || a.type === 'crypto_wallet')
			.map((a) => ({ id: a.id, name: a.name })),
		accounts: accounts.map((a) => ({ id: a.id, name: a.name })),
		securities: listSecurities(db).map((s) => ({ id: s.id, name: s.name }))
	};
	if (params.id === 'neu') return { plan: null, ...options };
	const plan = getSavingsPlan(db, params.id);
	if (!plan) error(404, amountsTexts.planNotFound);
	return { plan, ...options };
};

export const actions: Actions = {
	save: async ({ request, params }) => {
		const raw = formObject(await request.formData());
		const parsed = schema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		const { amount, ...rest } = parsed.data;
		const input = { ...rest, amountCents: amount };
		const db = getDb();
		const today = toIsoDate();
		if (params.id === 'neu') createSavingsPlan(db, input);
		else updateSavingsPlan(db, params.id, input, today);
		// A plan that is due today is executed right away, not only at night.
		runSavingsPlans(db, today, getSetting(db, 'recurring_auto_book'));
		redirect(303, '/depot/sparplaene?ok');
	},
	delete: ({ params }) => {
		deleteSavingsPlan(getDb(), params.id);
		redirect(303, '/depot/sparplaene?ok');
	}
};
