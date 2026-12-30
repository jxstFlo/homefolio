import { error, fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { toIsoDate } from '#lib/dates.ts';
import { cents } from '#lib/money/index.ts';
import { getDb } from '#lib/server/db.ts';
import { fieldErrors, formObject, zCents, zDate } from '#lib/server/forms.ts';
import { cashBalances, getAccount, reconcileAccount } from '#lib/server/services/accounts.ts';
import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/common/index.ts';

const reconcileSchema = z.object({ actualBalance: zCents, date: zDate });

export const load: PageServerLoad = ({ params }) => {
	const db = getDb();
	const account = getAccount(db, params.id);
	if (!account || account.type === 'brokerage' || account.type === 'crypto_wallet')
		error(404, t.accountMissing);
	return {
		account: { id: account.id, name: account.name },
		cashCents: cashBalances(db).get(account.id) ?? cents(0),
		today: toIsoDate()
	};
};

export const actions: Actions = {
	reconcile: async ({ request, params }) => {
		const raw = formObject(await request.formData());
		const parsed = reconcileSchema.safeParse(raw);
		if (!parsed.success) {
			return fail(400, { errors: fieldErrors(parsed.error), values: raw });
		}
		const difference = reconcileAccount(
			getDb(),
			params.id,
			parsed.data.actualBalance,
			parsed.data.date
		);
		redirect(303, `/konten/${params.id}?abgleich=${difference === 0 ? 'gleich' : 'gebucht'}`);
	}
};
