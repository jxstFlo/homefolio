import { getDb } from '#lib/server/db.ts';
import { accountFormData, saveAccount } from '../../account-form.server.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => accountFormData(getDb(), params.id, url);

export const actions: Actions = {
	save: ({ request, params }) => saveAccount(getDb(), request, params.id)
};
