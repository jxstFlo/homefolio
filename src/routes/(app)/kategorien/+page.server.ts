import { categoryTree } from '#lib/domain/categories.ts';
import { getDb } from '#lib/server/db.ts';
import { listCategories } from '#lib/server/services/categories.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const all = listCategories(getDb(), { includeArchived: true }).filter((c) => c.kind !== 'system');
	const view = (c: (typeof all)[number]) => ({
		id: c.id,
		name: c.name,
		color: c.color,
		icon: c.icon,
		archived: c.archivedAt !== null
	});
	const tree = (kind: 'expense' | 'income') =>
		categoryTree(all.filter((c) => c.kind === kind)).map((node) => ({
			category: view(node.category),
			children: node.children.map(view)
		}));
	return { expense: tree('expense'), income: tree('income'), ok: url.searchParams.has('ok') };
};
