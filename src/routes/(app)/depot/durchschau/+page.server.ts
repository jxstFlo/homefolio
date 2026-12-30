import { fail } from '@sveltejs/kit';
import { toIsoDate } from '#lib/dates.ts';
import { ALLOCATION_DIMENSIONS } from '#lib/db/schema.ts';
import { INDEX_DATA_AS_OF } from '#lib/data/indices.ts';
import { getDb } from '#lib/server/db.ts';
import {
	portfolioLookThrough,
	refreshFundData,
	summarizeRefresh
} from '#lib/server/services/fund-data.ts';
import { getAccount } from '#lib/server/services/accounts.ts';
import { HOLDING_TYPES } from '#lib/server/services/portfolio.ts';
import { getSetting } from '#lib/server/settings.ts';
import { lastRun, runJob } from '../../../../jobs/runner.ts';
import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/insights/index.ts';
import { t as uiTexts } from '#lib/i18n/ui/index.ts';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const run = lastRun(db, 'funds:monthly');
	// opened from an account: only what lies in this depot
	const account = getAccount(db, url.searchParams.get('konto') ?? '');
	const depot = account && HOLDING_TYPES.includes(account.type) ? account : null;
	const lookThrough = portfolioLookThrough(db, toIsoDate(), depot?.id);
	// crypto and assets have no region: with nothing else the page starts with the classes
	const start =
		lookThrough.excludedCents.region === lookThrough.totalCents ? 'asset_class' : 'region';
	const dimension = ALLOCATION_DIMENSIONS.find((d) => d === url.searchParams.get('nach')) ?? start;
	return {
		dimension,
		account: depot ? { id: depot.id, name: depot.name } : null,
		lookThrough,
		indexDataAsOf: INDEX_DATA_AS_OF,
		fundDataEnabled: getSetting(db, 'fund_data_enabled'),
		lastRun: run ? { startedAt: run.startedAt, status: run.status, message: run.message } : null
	};
};

export const actions: Actions = {
	/** "Jetzt aktualisieren": the provider data of all held ETFs (only their identifiers are sent). */
	refresh: async () => {
		const db = getDb();
		if (!getSetting(db, 'fund_data_enabled'))
			return fail(400, {
				refreshError: t.providerOff
			});
		const run = await runJob(db, 'funds:monthly', async () =>
			summarizeRefresh(await refreshFundData(db))
		);
		if (run.status === 'error')
			return fail(500, { refreshError: run.message ?? uiTexts.error.title });
		return { refreshed: run.message ?? '' };
	}
};
