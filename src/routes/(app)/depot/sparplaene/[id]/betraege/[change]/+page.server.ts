import { loadAmountChange, removeAmount, saveAmountForm } from '#lib/server/amount-pages.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) =>
	loadAmountChange('plan', params.id, params.change);

export const actions: Actions = {
	save: ({ request, params }) => saveAmountForm('plan', params.id, params.change, request),
	delete: ({ params }) => removeAmount('plan', params.id, params.change)
};
