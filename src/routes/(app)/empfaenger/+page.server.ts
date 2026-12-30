import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { getDb } from '#lib/server/db.ts';
import {
	mergePayees,
	payeeStats,
	TransactionValidationError
} from '#lib/server/services/transactions.ts';
import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/payees/index.ts';

export const load: PageServerLoad = () => ({
	payees: payeeStats(getDb())
		.map((stat) => ({ name: stat.payee, count: stat.count }))
		.sort((a, b) => a.name.localeCompare(b.name, 'de'))
});

const name = z.string().trim().min(1).max(120);
const mergeSchema = z.object({ payees: z.array(name).min(2).max(50), into: name });

export const actions: Actions = {
	/** "Zusammenführen": all bookings of the chosen payees get the name to keep. */
	merge: async ({ request }) => {
		const form = await request.formData();
		const parsed = mergeSchema.safeParse({
			payees: form.getAll('payee'),
			into: form.get('into')
		});
		if (!parsed.success) {
			return fail(400, { errors: { _form: t.chooseTwo } });
		}
		try {
			const changed = mergePayees(getDb(), parsed.data.payees, parsed.data.into);
			return { merged: changed, into: parsed.data.into };
		} catch (error) {
			if (error instanceof TransactionValidationError) {
				return fail(400, { errors: { _form: error.message } });
			}
			throw error;
		}
	}
};
