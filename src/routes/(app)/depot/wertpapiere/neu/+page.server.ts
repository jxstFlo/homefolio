import { redirect } from '@sveltejs/kit';
import { SECURITY_KIND_LABELS } from '#lib/domain/portfolio.ts';
import { getDb } from '#lib/server/db.ts';
import { fieldErrors, formFailure, formObject } from '#lib/server/forms.ts';
import { createSecurity, PortfolioError } from '#lib/server/services/portfolio.ts';
import { _securitySchema } from '../[id]/+page.server.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	kinds: Object.entries(SECURITY_KIND_LABELS).map(([value, label]) => ({ value, label }))
});

export const actions: Actions = {
	save: async ({ request }) => {
		const raw = formObject(await request.formData());
		const parsed = _securitySchema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		let id: string;
		try {
			id = createSecurity(getDb(), parsed.data);
		} catch (e) {
			if (e instanceof PortfolioError) return formFailure(e.errors, raw);
			throw e;
		}
		redirect(303, `/depot/wertpapiere/${id}?hinweis=gespeichert`);
	}
};
