import { error, redirect } from '@sveltejs/kit';
import { toIsoDate } from '#lib/dates.ts';
import { TRADE_TYPE_LABELS, WALLET_TRADE_TYPE_LABELS } from '#lib/domain/portfolio.ts';
import { isUuid } from '#lib/ids.ts';
import { getDb } from '#lib/server/db.ts';
import {
	fieldErrors,
	formFailure,
	formObject,
	zDate,
	zId,
	zOptionalText,
	zQuantity
} from '#lib/server/forms.ts';
import { z } from 'zod';
import { listAccounts } from '#lib/server/services/accounts.ts';
import {
	createTrade,
	deleteTrade,
	getTrade,
	listSecurities,
	HOLDING_TYPES,
	PortfolioError,
	transferHolding,
	updateTrade
} from '#lib/server/services/portfolio.ts';
import { tradeSchema } from '#lib/server/trade-form.ts';
import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/trades/index.ts';

export const load: PageServerLoad = ({ params, url }) => {
	const db = getDb();
	const accounts = listAccounts(db, { includeArchived: true });
	const options = {
		today: toIsoDate(),
		types: Object.entries(TRADE_TYPE_LABELS).map(([value, label]) => ({ value, label })),
		walletTypes: Object.entries(WALLET_TRADE_TYPE_LABELS).map(([value, label]) => ({
			value,
			label
		})),
		// depots and crypto wallets
		depots: accounts
			.filter((a) => HOLDING_TYPES.includes(a.type))
			.map((a) => ({ id: a.id, name: a.name, wallet: a.type === 'crypto_wallet' })),
		cashAccounts: accounts
			.filter((a) => !a.archivedAt && !HOLDING_TYPES.includes(a.type))
			.map((a) => ({ id: a.id, name: a.name })),
		securities: listSecurities(db).map((s) => ({
			id: s.id,
			name: s.name,
			crypto: s.kind === 'crypto',
			decimals: s.quantityDecimals
		}))
	};
	if (params.id === 'neu') {
		const preset = url.searchParams.get('wertpapier');
		const account = url.searchParams.get('konto');
		return {
			trade: null,
			presetSecurityId: isUuid(preset) ? preset : null,
			presetAccountId: isUuid(account) ? account : null,
			...options
		};
	}
	const trade = getTrade(db, params.id);
	if (!trade) error(404, t.notFound);
	return { trade, presetSecurityId: null, presetAccountId: null, ...options };
};

/** "Übertrag": units move to another wallet/depot without gain or loss. */
const transferSchema = z
	.object({
		accountId: zId,
		toAccountId: z
			.string()
			.refine((value) => value !== '', { error: () => t.targetNeeded })
			.pipe(zId),
		securityId: zId,
		date: zDate,
		quantity: zQuantity,
		note: zOptionalText(300)
	})
	.transform((data) => ({
		fromAccountId: data.accountId,
		toAccountId: data.toAccountId,
		securityId: data.securityId,
		date: data.date,
		quantity: data.quantity,
		note: data.note
	}));

export const actions: Actions = {
	save: async ({ request, params }) => {
		const raw = formObject(await request.formData());
		if (raw.type === 'transfer' && params.id === 'neu') {
			const transfer = transferSchema.safeParse(raw);
			if (!transfer.success) return formFailure(fieldErrors(transfer.error), raw);
			try {
				transferHolding(getDb(), transfer.data);
			} catch (e) {
				if (e instanceof PortfolioError) return formFailure(e.errors, raw);
				throw e;
			}
			redirect(303, '/depot/transaktionen?ok');
		}
		const parsed = tradeSchema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		try {
			if (params.id === 'neu') createTrade(getDb(), parsed.data);
			else updateTrade(getDb(), params.id, parsed.data);
		} catch (e) {
			if (e instanceof PortfolioError) return formFailure(e.errors, raw);
			throw e;
		}
		redirect(303, '/depot/transaktionen?ok');
	},
	delete: ({ params }) => {
		try {
			deleteTrade(getDb(), params.id);
		} catch (e) {
			if (e instanceof PortfolioError) return formFailure(e.errors);
			throw e;
		}
		redirect(303, '/depot/transaktionen?ok');
	}
};
