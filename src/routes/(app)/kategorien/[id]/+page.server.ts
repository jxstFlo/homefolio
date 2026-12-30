import { error, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { categoryPath } from '#lib/domain/categories.ts';
import { getDb } from '#lib/server/db.ts';
import {
	fieldErrors,
	formFailure,
	formObject,
	zColor,
	zId,
	zOptionalId,
	zText
} from '#lib/server/forms.ts';
import {
	CategoryError,
	createCategory,
	getCategory,
	listCategories,
	mergeCategories,
	setCategoryArchived,
	updateCategory
} from '#lib/server/services/categories.ts';
import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/categories/index.ts';

const schema = z.object({
	name: zText('name', 60),
	kind: z.enum(['expense', 'income']),
	parentId: zOptionalId,
	color: zColor,
	icon: z.string().min(1).max(30)
});

export const load: PageServerLoad = ({ params }) => {
	const db = getDb();
	const all = listCategories(db, { includeArchived: true }).filter((c) => c.kind !== 'system');
	const parents = all
		.filter((c) => c.parentId === null && c.id !== params.id)
		.map((c) => ({ id: c.id, name: c.name, kind: c.kind }));
	if (params.id === 'neu') return { category: null, parents, mergeTargets: [] };
	const category = getCategory(db, params.id);
	if (!category || category.kind === 'system') error(404, t.notFound);
	return {
		parents,
		mergeTargets: all
			.filter((c) => c.kind === category.kind && c.id !== category.id && c.parentId !== category.id)
			.map((c) => ({ id: c.id, path: categoryPath(c, all) }))
			.sort((a, b) => a.path.localeCompare(b.path, 'de')),
		category: {
			id: category.id,
			name: category.name,
			kind: category.kind,
			parentId: category.parentId,
			color: category.color,
			icon: category.icon,
			archived: category.archivedAt !== null
		}
	};
};

const guarded = (run: () => void) => {
	try {
		run();
	} catch (e) {
		if (e instanceof CategoryError) return formFailure({ _form: e.message });
		throw e;
	}
	return null;
};

export const actions: Actions = {
	save: async ({ request, params }) => {
		const raw = formObject(await request.formData());
		const parsed = schema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		const db = getDb();
		const failure = guarded(() =>
			params.id === 'neu'
				? createCategory(db, parsed.data)
				: updateCategory(db, params.id, parsed.data)
		);
		if (failure) return failure;
		redirect(303, '/kategorien?ok');
	},
	archive: ({ params }) => {
		const failure = guarded(() => setCategoryArchived(getDb(), params.id, true));
		if (failure) return failure;
		redirect(303, '/kategorien?ok');
	},
	unarchive: ({ params }) => {
		const failure = guarded(() => setCategoryArchived(getDb(), params.id, false));
		if (failure) return failure;
		redirect(303, '/kategorien?ok');
	},
	merge: async ({ request, params }) => {
		const target = zId.safeParse((await request.formData()).get('targetId'));
		if (!target.success) return formFailure({ _form: t.targetNeeded });
		const failure = guarded(() => mergeCategories(getDb(), params.id, target.data));
		if (failure) return failure;
		redirect(303, '/kategorien?ok');
	}
};
