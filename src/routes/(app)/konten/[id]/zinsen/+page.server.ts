import { error, redirect } from '@sveltejs/kit';
import { toIsoDate } from '#lib/dates.ts';
import { earnsInterest, rateOn } from '#lib/domain/interest.ts';
import { isUuid } from '#lib/ids.ts';
import { getDb } from '#lib/server/db.ts';
import { getAccount } from '#lib/server/services/accounts.ts';
import { deleteRate, interestOutlook, listRates } from '#lib/server/services/interest.ts';
import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/common/index.ts';

function earningAccount(id: string) {
	const account = getAccount(getDb(), id);
	if (!account || !earnsInterest(account.type)) error(404, t.accountMissing);
	return account;
}

export const load: PageServerLoad = ({ params }) => {
	const account = earningAccount(params.id);
	const today = toIsoDate();
	const rates = listRates(getDb(), account.id);
	const currentNormal = rates.find((rate) => rate.validUntil === null && rate.validFrom <= today);
	const currentPromo = rates.find(
		(rate) => rate.validUntil !== null && rate.validFrom <= today && today <= rate.validUntil
	);
	return {
		account: {
			id: account.id,
			name: account.name,
			isFixedDeposit: account.type === 'fixed_deposit'
		},
		currentRateBp: rateOn(rates, today),
		outlook: interestOutlook(getDb(), account),
		rates: rates.map((rate) => ({
			id: rate.id,
			validFrom: rate.validFrom,
			validUntil: rate.validUntil,
			rateBp: rate.rateBp,
			state:
				rate === (currentPromo ?? currentNormal)
					? ('current' as const)
					: rate === currentNormal
						? ('after' as const)
						: rate.validFrom > today
							? ('planned' as const)
							: ('past' as const)
		}))
	};
};

export const actions: Actions = {
	/** Swipe to delete in the list. */
	delete: async ({ request, params }) => {
		const account = earningAccount(params.id);
		const id = (await request.formData()).get('id');
		if (isUuid(id) && listRates(getDb(), account.id).some((rate) => rate.id === id))
			deleteRate(getDb(), id, toIsoDate());
		redirect(303, `/konten/${account.id}/zinsen?ok`);
	}
};
