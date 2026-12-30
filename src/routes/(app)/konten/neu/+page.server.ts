import { getDb } from '#lib/server/db.ts';
import { accountFormData, saveAccount } from '../account-form.server.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => accountFormData(getDb(), null, url);

export const actions: Actions = {
	save: ({ request }) => saveAccount(getDb(), request, null)
};
