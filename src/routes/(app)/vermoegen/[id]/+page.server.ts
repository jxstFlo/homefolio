import { error, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { addDays, toIsoDate } from '#lib/dates.ts';
import { isUuid } from '#lib/ids.ts';
import {
	ASSET_UNIT_LABELS,
	isMetal,
	METALS,
	quantityOn,
	unitShort,
	type AssetUnit
} from '#lib/domain/asset-price.ts';
import { t } from '#lib/i18n/assets/index.ts';
import { numberError } from '#lib/number-errors.ts';
import {
	cents,
	DEFAULT_DECIMALS,
	formatQuantity,
	ONE_UNIT,
	parseQuantity,
	quantity,
	quantityInput,
	roundQuantity,
	type Quantity
} from '#lib/money/index.ts';
import { getDb } from '#lib/server/db.ts';
import {
	fieldErrors,
	formFailure,
	formObject,
	zCents,
	zDate,
	zOptionalId,
	zOptionalText,
	zPrice
} from '#lib/server/forms.ts';
import {
	deleteQuantityChange,
	getPriceLink,
	linkedValues,
	quantityFlows,
	saveQuantityChange
} from '#lib/server/services/asset-prices.ts';
import { accountSeries } from '#lib/server/services/snapshots.ts';
import { accountValues } from '#lib/server/services/networth.ts';
import { setPrice } from '#lib/server/services/portfolio.ts';
import { getSetting } from '#lib/server/settings.ts';
import {
	deleteValuation,
	getAccount,
	listValuations,
	setValuation
} from '#lib/server/services/accounts.ts';
import type { Actions, PageServerLoad } from './$types';

function assetOrLoan(id: string) {
	const account = getAccount(getDb(), id);
	if (!account || (account.type !== 'asset' && account.type !== 'loan')) error(404, t.notFound);
	return account;
}

/** "2 Unzen", "1 Unze", "62,2 g" */
function amountText(value: Quantity, unit: AssetUnit): string {
	const shown = roundQuantity(value, DEFAULT_DECIMALS);
	return `${formatQuantity(shown)} ${unitShort(unit, shown !== ONE_UNIT)}`;
}

/** A payment without a quantity is pointed out for a month. */
const HINT_DAYS = 31;

export const load: PageServerLoad = ({ params, url }) => {
	const db = getDb();
	const account = assetOrLoan(params.id);
	const today = toIsoDate();
	const link = getPriceLink(db, account.id);
	const valueCents = accountValues(db, today).get(account.id) ?? cents(0);
	const linked = link ? linkedValues(db, today).get(account.id) : undefined;
	const history = accountSeries(db, account.id, today, valueCents);
	return {
		ok: url.searchParams.has('ok'),
		today,
		account: {
			id: account.id,
			name: account.name,
			isLoan: account.type === 'loan',
			openingDate: account.openingDate,
			openingBalanceCents: account.openingBalanceCents,
			valueCents
		},
		history,
		priceLink: link && {
			source: link.source === 'ticker' ? (link.symbol ?? '') : METALS[link.source].label,
			amount: amountText(quantityOn(link, link.changes, today), link.unit),
			startAmount: amountText(link.quantity, link.unit),
			unit: unitShort(link.unit),
			changes: link.changes
				.map((change) => {
					const sold = change.quantity < 0n;
					const amount = quantity(sold ? -change.quantity : change.quantity);
					return {
						id: change.id,
						date: change.date,
						sold,
						note: change.note,
						unit: unitShort(change.unit),
						quantity: quantityInput(amount),
						amount: `${sold ? '−' : '+'}${amountText(amount, change.unit)}`
					};
				})
				.reverse(),
			openPayments: quantityFlows(db, account.id, today).unmatched.filter(
				(payment) =>
					payment.date > account.openingDate && payment.date >= addDays(today, -HINT_DAYS)
			),
			fineness: link.finenessE4,
			premiumBp: link.premiumBp,
			currency: link.currency,
			priceUnit: ASSET_UNIT_LABELS[link.priceUnit],
			metal: isMetal(link.source),
			basis: linked?.basis ?? null,
			price: linked?.price ?? null,
			fetchEnabled: getSetting(db, 'price_fetch_enabled')
		},
		valuations: listValuations(db, account.id).map((v) => ({
			id: v.id,
			date: v.date,
			valueCents: v.valueCents,
			note: v.note
		}))
	};
};

const schema = z.object({
	date: zDate,
	value: zCents.refine((v) => v >= 0, { error: () => t.noMinus }),
	note: zOptionalText(200)
});

const quantitySchema = z.object({
	id: zOptionalId,
	kind: z.enum(['buy', 'sell']),
	date: zDate,
	quantity: z.string().transform((value, ctx): Quantity => {
		const parsed = parseQuantity(value.trim(), DEFAULT_DECIMALS);
		if (parsed === null || parsed <= 0n) {
			ctx.addIssue({
				code: 'custom',
				message: numberError(value, t.quantityNeeded)
			});
			return z.NEVER;
		}
		return parsed;
	}),
	note: zOptionalText(200)
});

const priceSchema = z.object({ date: zDate, price: zPrice });

export const actions: Actions = {
	add: async ({ request, params }) => {
		const account = assetOrLoan(params.id);
		const raw = formObject(await request.formData());
		const parsed = schema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		// A loan is entered as "remaining debt" and stored as a negative balance.
		const value = account.type === 'loan' ? cents(-parsed.data.value || 0) : parsed.data.value;
		setValuation(getDb(), account.id, parsed.data.date, value, parsed.data.note);
		redirect(303, `/vermoegen/${account.id}?ok`);
	},
	/** A price-linked asset: enter the price by hand (wins over the fetched one of that day). */
	price: async ({ request, params }) => {
		const account = assetOrLoan(params.id);
		const db = getDb();
		const link = getPriceLink(db, account.id);
		if (!link) error(404, t.notFound);
		const raw = formObject(await request.formData());
		const parsed = priceSchema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		setPrice(db, link.securityId, parsed.data.date, parsed.data.price, 'manual');
		redirect(303, `/vermoegen/${account.id}?ok`);
	},
	/** A price-linked asset: more or less of it from a day on. */
	quantity: async ({ request, params }) => {
		const account = assetOrLoan(params.id);
		const raw = formObject(await request.formData());
		const parsed = quantitySchema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		const { id, kind, date, note } = parsed.data;
		const problem = saveQuantityChange(getDb(), account.id, id, {
			date,
			quantity: quantity(kind === 'sell' ? -parsed.data.quantity : parsed.data.quantity),
			note
		});
		if (problem) return formFailure({ _form: problem }, raw);
		redirect(303, `/vermoegen/${account.id}?ok`);
	},
	deleteQuantity: async ({ request, params }) => {
		const account = assetOrLoan(params.id);
		const id = (await request.formData()).get('id');
		const problem = isUuid(id) ? deleteQuantityChange(getDb(), account.id, id) : null;
		if (problem) return formFailure({ _form: problem });
		redirect(303, `/vermoegen/${account.id}?ok`);
	},
	delete: async ({ request, params }) => {
		assetOrLoan(params.id);
		const id = (await request.formData()).get('id');
		if (isUuid(id)) deleteValuation(getDb(), id);
		redirect(303, `/vermoegen/${params.id}?ok`);
	}
};
