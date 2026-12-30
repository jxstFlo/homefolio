import { getDb } from '#lib/server/db.ts';
import { listCategories } from '#lib/server/services/categories.ts';
import { listTemplates } from '#lib/server/services/templates.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const categories = listCategories(db, { includeArchived: true });
	return {
		ok: url.searchParams.has('ok'),
		templates: listTemplates(db).map((template) => {
			const category = categories.find((c) => c.id === template.categoryId);
			return {
				id: template.id,
				name: template.name,
				type: template.type,
				amountCents: template.amountCents,
				categoryName: category?.name ?? null,
				categoryColor: category?.color ?? null,
				categoryIcon: category?.icon ?? null
			};
		})
	};
};
