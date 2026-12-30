import { redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { toIsoDate } from '#lib/dates.ts';
import { BASE_RATES_BP, CHURCH_RATES, type ChurchRate } from '#lib/domain/tax-rules.ts';
import { t as formTexts } from '#lib/i18n/forms/index.ts';
import { t } from '#lib/i18n/taxes/index.ts';
import { parseDecimal } from '#lib/money/decimal.ts';
import { getDb } from '#lib/server/db.ts';
import { fieldErrors, formFailure, formObject } from '#lib/server/forms.ts';
import { getSetting } from '#lib/server/settings.ts';
import { saveTaxBasics } from '#lib/server/services/tax-settings.ts';
import type { Actions, PageServerLoad } from './$types';

const schema = z.object({
	churchRate: z
		.enum(CHURCH_RATES.map(String) as [string, ...string[]], { error: () => formTexts.choose })
		.transform((value) => Number(value) as ChurchRate),
	/** Empty = not known yet. The rate can be negative, as in 2021. */
	baseRate: z
		.string()
		.default('')
		.transform((value, ctx): number | null => {
			const text = value.replace('%', '').trim();
			if (text === '') return null;
			const bp = parseDecimal(text, 2);
			if (bp === null || bp < -1_000 || bp > 2_000) {
				ctx.addIssue({ code: 'custom', message: t.basics.baseRateError });
				return z.NEVER;
			}
			return bp;
		})
});

/** The running year, as long as the app does not bring its Basiszins. */
function openYear(): number | null {
	const year = Number(toIsoDate().slice(0, 4));
	return year in BASE_RATES_BP ? null : year;
}

export const load: PageServerLoad = () => {
	const db = getDb();
	const year = openYear();
	return {
		churchRate: getSetting(db, 'tax_church_rate'),
		baseRateYear: year,
		baseRateBp: year ? (getSetting(db, 'tax_base_rates')[year] ?? null) : null
	};
};

export const actions: Actions = {
	save: async ({ request }) => {
		const raw = formObject(await request.formData());
		const parsed = schema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		const year = openYear();
		saveTaxBasics(getDb(), {
			churchRate: parsed.data.churchRate,
			baseRate: year ? { year, rateBp: parsed.data.baseRate } : undefined
		});
		redirect(303, '/steuern?ok');
	}
};
