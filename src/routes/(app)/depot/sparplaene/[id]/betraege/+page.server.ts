import { loadAmounts, removeAmount } from '#lib/server/amount-pages.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => loadAmounts('plan', params.id);

export const actions: Actions = {
	/** Swipe to delete in the list. */
	delete: async ({ request, params }) =>
		removeAmount('plan', params.id, (await request.formData()).get('id'))
};
