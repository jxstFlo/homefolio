import { error, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { toIsoDate } from '#lib/dates.ts';
import { saverAllowance } from '#lib/domain/tax-rules.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t } from '#lib/i18n/taxes/index.ts';
import { formatCents, ZERO_CENTS } from '#lib/money/index.ts';
import { getDb } from '#lib/server/db.ts';
import { fieldErrors, formFailure, formObject, zOptionalCents } from '#lib/server/forms.ts';
import { getBank } from '#lib/server/services/accounts.ts';
import { bankTaxYear, MAX_ALLOWANCE, saveBankTaxYear } from '#lib/server/services/tax-settings.ts';
import type { Actions, PageServerLoad } from './$types';

const amount = zOptionalCents
	.transform((value) => value ?? ZERO_CENTS)
	.refine((value) => value >= 0, { error: () => commonTexts.notNegative });

const schema = z.object({
	allowance: amount.refine((value) => value <= MAX_ALLOWANCE, {
		error: () => t.allowance.tooMuch(formatCents(MAX_ALLOWANCE))
	}),
	otherIncome: amount
});

function find(params: { bank: string; year: string }) {
	const bank = getBank(getDb(), params.bank);
	const year = Number(params.year);
	const current = Number(toIsoDate().slice(0, 4));
	if (!bank || !Number.isInteger(year) || year < 2018 || year > current + 1)
		error(404, t.pageMissing);
	return { bank, year };
}

export const load: PageServerLoad = ({ params }) => {
	const { bank, year } = find(params);
	return {
		bank: { id: bank.id, name: bank.name },
		year,
		limitCents: saverAllowance(year),
		...bankTaxYear(getDb(), bank.id, year)
	};
};

export const actions: Actions = {
	save: async ({ request, params }) => {
		const { bank, year } = find(params);
		const raw = formObject(await request.formData());
		const parsed = schema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		saveBankTaxYear(getDb(), bank.id, year, {
			allowanceCents: parsed.data.allowance,
			otherIncomeCents: parsed.data.otherIncome
		});
		redirect(303, `/steuern?jahr=${year}&ok`);
	}
};
