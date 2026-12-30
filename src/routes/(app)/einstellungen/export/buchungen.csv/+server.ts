import { toIsoDate } from '#lib/dates.ts';
import { getDb } from '#lib/server/db.ts';
import { exportTransactionsCsv } from '#lib/server/services/data-export.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	return new Response(exportTransactionsCsv(getDb()), {
		headers: {
			'Content-Type': 'text/csv; charset=utf-8',
			'Content-Disposition': `attachment; filename="finanzen-buchungen-${toIsoDate()}.csv"`,
			'Cache-Control': 'no-store'
		}
	});
};
