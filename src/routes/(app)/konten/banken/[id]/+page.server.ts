import { error, redirect } from '@sveltejs/kit';
import { bankSchema } from '#lib/server/account-form.ts';
import { getDb } from '#lib/server/db.ts';
import { fieldErrors, formFailure, formObject } from '#lib/server/forms.ts';
import {
	AccountError,
	createBank,
	deleteBank,
	getBank,
	updateBank
} from '#lib/server/services/accounts.ts';
import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/accounts/index.ts';

export const load: PageServerLoad = ({ params }) => {
	if (params.id === 'neu') return { bank: null };
	const bank = getBank(getDb(), params.id);
	if (!bank) error(404, t.bankNotFound);
	return { bank: { id: bank.id, name: bank.name, short: bank.short, color: bank.color } };
};

export const actions: Actions = {
	save: async ({ request, params }) => {
		const raw = formObject(await request.formData());
		const parsed = bankSchema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		const db = getDb();
		if (params.id === 'neu') createBank(db, parsed.data);
		else updateBank(db, params.id, parsed.data);
		redirect(303, '/konten?ok=1');
	},
	delete: ({ params }) => {
		try {
			deleteBank(getDb(), params.id);
		} catch (e) {
			if (e instanceof AccountError) return formFailure({ _form: e.message });
			throw e;
		}
		redirect(303, '/konten?ok=1');
	}
};
