import { redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { currentAsTargets, parsePercentBp } from '#lib/domain/rebalancing.ts';
import { getDb } from '#lib/server/db.ts';
import {
	fieldErrors,
	formFailure,
	formObject,
	zCheckbox,
	zOptionalCents
} from '#lib/server/forms.ts';
import { cents } from '#lib/money/index.ts';
import { PortfolioError } from '#lib/server/services/portfolio.ts';
import { listRebalancingItems, saveRebalancing } from '#lib/server/services/rebalancing.ts';
import { getSetting } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/rebalancing/index.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';

const zPercent = z.string().transform((value, ctx): number => {
	const bp = parsePercentBp(value);
	if (bp === null) {
		ctx.addIssue({ code: 'custom', message: t.percentNeeded });
		return z.NEVER;
	}
	return bp;
});

const schema = z.object({
	tolerance: zPercent,
	minOrder: zOptionalCents.refine((value) => value === null || value >= 0, {
		error: () => commonTexts.notNegative
	}),
	wholeUnits: zCheckbox
});

export const load: PageServerLoad = () => {
	const db = getDb();
	const { toleranceBp, minOrderCents, wholeUnits } = getSetting(db, 'rebalancing');
	const items = listRebalancingItems(db);
	const current = currentAsTargets(items.map((item) => item.valueCents));
	return {
		toleranceBp,
		minOrderCents: cents(minOrderCents),
		wholeUnits,
		items: items.map((item, index) => ({
			id: item.id,
			name: item.name,
			goalBp: item.goalBp,
			/** Share today in whole percents; null when not held. */
			currentPercent: item.valueCents > 0 ? current[index] : null
		}))
	};
};

export const actions: Actions = {
	save: async ({ request }) => {
		const db = getDb();
		const raw = formObject(await request.formData());
		const parsed = schema.safeParse(raw);
		const errors = parsed.success ? {} : fieldErrors(parsed.error);
		const targets: { securityId: string; targetBp: number }[] = [];
		for (const { id } of listRebalancingItems(db)) {
			const text = raw[`ziel-${id}`];
			if (typeof text !== 'string' || text.trim() === '') continue;
			const goal = zPercent.safeParse(text);
			if (goal.success) targets.push({ securityId: id, targetBp: goal.data });
			else errors[`ziel-${id}`] = goal.error.issues[0].message;
		}
		if (!parsed.success || Object.keys(errors).length > 0) return formFailure(errors, raw);
		try {
			saveRebalancing(db, {
				targets,
				toleranceBp: parsed.data.tolerance,
				minOrderCents: parsed.data.minOrder ?? cents(0),
				wholeUnits: parsed.data.wholeUnits
			});
		} catch (error) {
			if (error instanceof PortfolioError) return formFailure(error.errors, raw);
			throw error;
		}
		redirect(303, '/depot/rebalancing?ok');
	}
};
