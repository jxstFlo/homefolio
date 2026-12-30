import type { Db } from '#lib/db/client.ts';
import { refreshFundData, summarizeRefresh } from '#lib/server/services/fund-data.ts';
import { getSetting } from '#lib/server/settings.ts';
import { t } from '#lib/i18n/prices/index.ts';

/** Once a month: the published holdings of the held ETFs (only with the setting on). */
export async function fundsJob(db: Db): Promise<string> {
	if (!getSetting(db, 'fund_data_enabled')) return t.fundsOff;
	return summarizeRefresh(await refreshFundData(db));
}
