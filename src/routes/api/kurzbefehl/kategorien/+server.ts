import { text } from '@sveltejs/kit';
import { getDb } from '#lib/server/db.ts';
import { verifyApiToken } from '#lib/server/services/api-tokens.ts';
import { categoryUsage, listCategories } from '#lib/server/services/categories.ts';
import { addDays, toIsoDate } from '#lib/dates.ts';
import type { RequestHandler } from './$types';
import { t } from '#lib/i18n/shortcuts/index.ts';

/** Category names, one per line, most used first – for "Aus Liste auswählen" in Shortcuts. */
export const GET: RequestHandler = ({ request, url }) => {
	const db = getDb();
	if (!verifyApiToken(db, request.headers.get('authorization'))) {
		return text(t.badKey, { status: 401 });
	}
	const kind = url.searchParams.get('art') === 'einnahme' ? 'income' : 'expense';
	const usage = categoryUsage(db, addDays(toIsoDate(), -90));
	const names = listCategories(db)
		.filter((category) => category.kind === kind)
		.sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0))
		.map((category) => category.name);
	return text(names.join('\n'));
};
