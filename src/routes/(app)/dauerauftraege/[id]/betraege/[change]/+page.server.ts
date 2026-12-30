import { loadAmountChange, removeAmount, saveAmountForm } from '#lib/server/amount-pages.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) =>
	loadAmountChange('order', params.id, params.change);

export const actions: Actions = {
	save: ({ request, params }) => saveAmountForm('order', params.id, params.change, request),
	delete: ({ params }) => removeAmount('order', params.id, params.change)
};
