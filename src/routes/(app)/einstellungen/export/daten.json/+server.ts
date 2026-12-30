import { toIsoDate } from '#lib/dates.ts';
import { getDb } from '#lib/server/db.ts';
import { getEnv } from '#lib/server/env.ts';
import { exportAllJson } from '#lib/server/services/data-export.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	return new Response(exportAllJson(getDb(), getEnv().appVersion), {
		headers: {
			'Content-Type': 'application/json; charset=utf-8',
			'Content-Disposition': `attachment; filename="finanzen-daten-${toIsoDate()}.json"`,
			'Cache-Control': 'no-store'
		}
	});
};
