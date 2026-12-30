import { error, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { getDb } from '#lib/server/db.ts';
import {
	fieldErrors,
	formFailure,
	formObject,
	zOptionalCents,
	zOptionalId,
	zOptionalText,
	zText
} from '#lib/server/forms.ts';
import {
	createTemplate,
	deleteTemplate,
	getTemplate,
	updateTemplate
} from '#lib/server/services/templates.ts';
import { transactionFormOptions } from '#lib/server/transaction-form.ts';
import type { Actions, PageServerLoad } from './$types';
import { t as formsTexts } from '#lib/i18n/forms/index.ts';
import { t } from '#lib/i18n/templates/index.ts';

const schema = z.object({
	name: zText('name', 40),
	type: z.enum(['expense', 'income']),
	amount: zOptionalCents.refine((v) => v === null || v > 0, {
		error: () => formsTexts.amountNotPositive
	}),
	categoryId: zOptionalId,
	accountId: zOptionalId,
	payee: zOptionalText(120)
});

export const load: PageServerLoad = ({ params }) => {
	const db = getDb();
	const options = transactionFormOptions(db);
	if (params.id === 'neu') return { template: null, ...options };
	const template = getTemplate(db, params.id);
	if (!template) error(404, t.notFound);
	return {
		...options,
		template: {
			id: template.id,
			name: template.name,
			type: template.type,
			amountCents: template.amountCents,
			categoryId: template.categoryId,
			accountId: template.accountId,
			payee: template.payee
		}
	};
};

export const actions: Actions = {
	save: async ({ request, params }) => {
		const raw = formObject(await request.formData());
		const parsed = schema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		const { amount, ...rest } = parsed.data;
		const input = { ...rest, amountCents: amount };
		const db = getDb();
		if (params.id === 'neu') createTemplate(db, input);
		else updateTemplate(db, params.id, input);
		redirect(303, '/vorlagen?ok');
	},
	delete: ({ params }) => {
		deleteTemplate(getDb(), params.id);
		redirect(303, '/vorlagen?ok');
	}
};
