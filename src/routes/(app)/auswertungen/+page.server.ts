import {
	addMonthsToMonth,
	firstDayOfMonth,
	formatDate,
	formatMonth,
	isIsoDate,
	isIsoMonth,
	lastDayOfMonth,
	monthOf,
	toIsoDate
} from '#lib/dates.ts';
import { categoryPath } from '#lib/domain/categories.ts';
import { isUuid } from '#lib/ids.ts';
import { getDb } from '#lib/server/db.ts';
import { listCategories } from '#lib/server/services/categories.ts';
import { periodReport } from '#lib/server/services/reports.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const today = toIsoDate();
	const param = (name: string) => url.searchParams.get(name) ?? '';

	const kind = ['jahr', 'frei'].includes(param('zeitraum')) ? param('zeitraum') : 'monat';
	let from: string;
	let to: string;
	let label: string;
	let previous: string | null = null;
	let next: string | null = null;

	if (kind === 'jahr') {
		const year = /^\d{4}$/.test(param('jahr')) ? Number(param('jahr')) : Number(today.slice(0, 4));
		from = `${year}-01-01`;
		to = `${year}-12-31`;
		label = String(year);
		previous = `?zeitraum=jahr&jahr=${year - 1}`;
		next = `?zeitraum=jahr&jahr=${year + 1}`;
	} else if (kind === 'frei') {
		from = isIsoDate(param('von')) ? param('von') : firstDayOfMonth(monthOf(today));
		to =
			isIsoDate(param('bis')) && param('bis') >= from ? param('bis') : today >= from ? today : from;
		label = `${formatDate(from)} – ${formatDate(to)}`;
	} else {
		const month = isIsoMonth(param('monat')) ? param('monat') : monthOf(today);
		from = firstDayOfMonth(month);
		to = lastDayOfMonth(month);
		label = formatMonth(month);
		previous = `?zeitraum=monat&monat=${addMonthsToMonth(month, -1)}`;
		next = `?zeitraum=monat&monat=${addMonthsToMonth(month, 1)}`;
	}

	const all = listCategories(db, { includeArchived: true }).filter((c) => c.kind !== 'system');
	const trendId = isUuid(param('kategorie')) ? param('kategorie') : null;
	const report = periodReport(db, from, to, trendId);
	const keep = new URLSearchParams(url.searchParams);
	keep.delete('kategorie');

	return {
		kind,
		from,
		to,
		label,
		previous,
		next,
		year: from.slice(0, 4),
		month: monthOf(from),
		query: keep.toString(),
		trendId,
		categories: all
			.map((c) => ({ id: c.id, path: categoryPath(c, all) }))
			.sort((a, b) => a.path.localeCompare(b.path, 'de')),
		...report
	};
};
