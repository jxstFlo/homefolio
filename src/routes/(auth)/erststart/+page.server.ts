import { redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { ACCOUNT_TYPES } from '#lib/db/schema.ts';
import { toIsoDate } from '#lib/dates.ts';
import { getDb } from '#lib/server/db.ts';
import { fieldErrors, formFailure, formObject, zCents, zText } from '#lib/server/forms.ts';
import { createAccount, createBank, hasAccounts } from '#lib/server/services/accounts.ts';
import { setSetting } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';

const schema = z.object({
	bankName: zText('bankName', 60),
	accountName: zText('accountName', 60),
	type: z.enum(ACCOUNT_TYPES),
	openingBalance: zCents
});

export const load: PageServerLoad = () => {
	if (hasAccounts(getDb())) redirect(303, '/');
	return {};
};

export const actions: Actions = {
	create: async ({ request }) => {
		const db = getDb();
		if (hasAccounts(db)) redirect(303, '/');
		const raw = formObject(await request.formData());
		const parsed = schema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);

		const bankId = createBank(db, {
			name: parsed.data.bankName,
			short: parsed.data.bankName.slice(0, 2).toUpperCase(),
			color: '#2f55d4'
		});
		const accountId = createAccount(db, {
			name: parsed.data.accountName,
			bankId,
			type: parsed.data.type,
			openingBalanceCents: parsed.data.openingBalance,
			openingDate: toIsoDate(),
			includeInNetWorth: true
		});
		setSetting(db, 'default_account_id', accountId);
		redirect(303, '/');
	}
};
