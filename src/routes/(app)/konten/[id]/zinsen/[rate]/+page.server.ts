import { error, fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { toIsoDate } from '#lib/dates.ts';
import { earnsInterest } from '#lib/domain/interest.ts';
import { zOptionalRate, zRate } from '#lib/server/account-form.ts';
import { getDb } from '#lib/server/db.ts';
import { fieldErrors, formFailure, formObject, zDate, zOptionalDate } from '#lib/server/forms.ts';
import { runAccountAutomation } from '#lib/server/services/account-automation.ts';
import { getAccount } from '#lib/server/services/accounts.ts';
import { deleteRate, listRates, saveRate } from '#lib/server/services/interest.ts';
import type { Actions, PageServerLoad } from './$types';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t } from '#lib/i18n/interest/index.ts';

const schema = z.object({
	kind: z.enum(['normal', 'promo']),
	rate: zRate,
	validFrom: zDate,
	validUntil: zOptionalDate,
	nextRate: zOptionalRate,
	paidChoice: z.enum(['keep', 'update']).nullable().catch(null),
	paidKey: z.string().catch('')
});

function find(params: { id: string; rate: string }) {
	const account = getAccount(getDb(), params.id);
	if (!account || !earnsInterest(account.type)) error(404, commonTexts.accountMissing);
	const rates = listRates(getDb(), account.id);
	const rate = params.rate === 'neu' ? null : rates.find((entry) => entry.id === params.rate);
	if (rate === undefined) error(404, t.rateNotFound);
	return { account, rates, rate };
}

export const load: PageServerLoad = ({ params }) => {
	const { account, rates, rate } = find(params);
	const today = toIsoDate();
	return {
		account: { id: account.id, name: account.name },
		today,
		rate: rate && {
			validFrom: rate.validFrom,
			validUntil: rate.validUntil,
			rateBp: rate.rateBp
		},
		/** Other normal rates: they decide what applies after a promotion. */
		others: rates
			.filter((entry) => entry !== rate)
			.map(({ validFrom, validUntil, rateBp }) => ({ validFrom, validUntil, rateBp }))
	};
};

export const actions: Actions = {
	save: async ({ request, params }) => {
		const { account, rate } = find(params);
		const raw = formObject(await request.formData());
		const parsed = schema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		const input = parsed.data;
		if (input.kind === 'promo' && input.validUntil === null)
			return formFailure({ validUntil: t.promoEndNeeded }, raw);
		const today = toIsoDate();
		const db = getDb();
		const result = saveRate(
			db,
			account.id,
			{
				id: rate?.id,
				validFrom: input.validFrom,
				validUntil: input.kind === 'promo' ? input.validUntil : null,
				rateBp: input.rate,
				nextRateBp: input.nextRate,
				paid: input.paidChoice && { choice: input.paidChoice, key: input.paidKey }
			},
			today
		);
		if (!result.ok)
			return fail(400, {
				errors: result.errors,
				values: raw,
				question: result.paid !== undefined,
				paid: result.paid && {
					key: result.paid.key,
					bookings: result.paid.bookings.map(({ id, date, bookedCents, newCents }) => ({
						id,
						date,
						bookedCents,
						newCents
					}))
				}
			});
		// Whatever is due today is booked right away, not only at night.
		runAccountAutomation(db, today);
		redirect(303, `/konten/${account.id}/zinsen?ok`);
	},
	delete: ({ params }) => {
		const { account, rate } = find(params);
		if (rate) deleteRate(getDb(), rate.id, toIsoDate());
		redirect(303, `/konten/${account.id}/zinsen?ok`);
	}
};
