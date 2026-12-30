// Shared by "Neues Konto" (/konten/neu) and "Konto bearbeiten" (/konten/[id]/bearbeiten).
import { error, redirect } from '@sveltejs/kit';
import { ACCOUNT_TYPE_LABELS } from '#lib/domain/accounts.ts';
import { earnsInterest, rateOn } from '#lib/domain/interest.ts';
import { toIsoDate } from '#lib/dates.ts';
import { cents } from '#lib/money/index.ts';
import { linkedValueCents } from '#lib/domain/asset-price.ts';
import { accountSchema, parsePriceLink } from '#lib/server/account-form.ts';
import { getSetting } from '#lib/server/settings.ts';
import {
	getPriceLink,
	latestLinkedPrice,
	previewPrices,
	savePriceLink,
	startQuantityProblem
} from '#lib/server/services/asset-prices.ts';
import { refreshLinkedPrices } from '#lib/server/services/price-fetch.ts';
import type { Db } from '#lib/db/client.ts';
import { fieldErrors, formFailure, formObject } from '#lib/server/forms.ts';
import {
	createAccount,
	createBank,
	getAccount,
	listAccounts,
	listBanks,
	updateAccount
} from '#lib/server/services/accounts.ts';
import {
	configureAutomation,
	runAccountAutomation
} from '#lib/server/services/account-automation.ts';
import {
	interestOutlook,
	listRates,
	saveRate,
	setMaturityDate
} from '#lib/server/services/interest.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t } from '#lib/i18n/accounts/index.ts';

/** Value of the "Neue Bank anlegen …" entry in the bank list of the form. */
export const NEW_BANK = 'neu';

export function accountFormData(db: Db, id: string | null, url: URL) {
	const banks = listBanks(db).map((bank) => ({ id: bank.id, name: bank.name }));
	const types = Object.entries(ACCOUNT_TYPE_LABELS).map(([value, label]) => ({ value, label }));
	const fundingAccounts = listAccounts(db)
		.filter(
			(a) =>
				a.id !== id &&
				a.type !== 'credit_card' &&
				a.type !== 'asset' &&
				a.type !== 'loan' &&
				a.type !== 'crypto_wallet'
		)
		.map((a) => ({ id: a.id, name: a.name }));
	const today = toIsoDate();
	const base = {
		banks,
		types,
		fundingAccounts,
		today,
		previewPrices: previewPrices(db, today),
		priceFetchEnabled: getSetting(db, 'price_fetch_enabled')
	};
	if (id === null) {
		// "Sachwert" and "Kredit" on the assets page link here with the type preselected.
		const preset = url.searchParams.get('art');
		return {
			...base,
			account: null,
			presetType: types.some((type) => type.value === preset) ? preset : null,
			presetBankId: banks.find((bank) => bank.id === url.searchParams.get('bank'))?.id ?? null
		};
	}
	const account = getAccount(db, id);
	if (!account) error(404, commonTexts.accountMissing);
	const rates = earnsInterest(account.type) ? listRates(db, account.id) : [];
	return {
		...base,
		presetType: null,
		presetBankId: null,
		priceLink: priceLinkValues(db, account.id),
		account: {
			id: account.id,
			name: account.name,
			bankId: account.bankId,
			type: account.type,
			openingBalanceCents: account.openingBalanceCents,
			openingDate: account.openingDate,
			includeInNetWorth: account.includeInNetWorth,
			settlementDay: account.settlementDay,
			settlementAccountId: account.settlementAccountId,
			nextSettlementDate: account.nextSettlementDate,
			maturityDate: account.maturityDate,
			/** Set once there is a rate: from then on rates are changed on the page "Zinsen". */
			interest:
				rates.length > 0
					? {
							rateBp: rateOn(rates, today),
							dueDate: interestOutlook(db, account)?.dueDate ?? null
						}
					: null
		}
	};
}

function priceLinkValues(db: Db, accountId: string) {
	const link = getPriceLink(db, accountId);
	if (!link) return null;
	return {
		source: link.source,
		ticker: link.source === 'ticker' ? link.symbol : null,
		currency: link.currency,
		quantity: link.quantity,
		unit: link.unit,
		priceUnit: link.priceUnit,
		finenessE4: link.finenessE4,
		premiumBp: link.premiumBp,
		/** Purchases and sales up to today: the form shows the value of today. */
		changes: link.changes
			.filter((change) => change.date <= toIsoDate())
			.map(({ date, quantity, unit }) => ({ date, quantity, unit }))
	};
}

export async function saveAccount(db: Db, request: Request, id: string | null) {
	const raw = formObject(await request.formData());
	// "Neue Bank anlegen" in the bank list: the bank is created together with the account.
	const wantsNewBank = raw.bankId === NEW_BANK;
	const newBankName = typeof raw.newBankName === 'string' ? raw.newBankName.trim() : '';
	const parsed = accountSchema.safeParse({ ...raw, bankId: wantsNewBank ? '' : raw.bankId });
	const errors = parsed.success ? {} : fieldErrors(parsed.error);
	if (wantsNewBank && newBankName === '') errors.newBankName = t.bankNameNeeded;
	else if (newBankName.length > 60) errors.newBankName = t.maxSixty;
	const priceLink =
		parsed.success && parsed.data.type === 'asset' ? parsePriceLink(raw) : { link: null };
	if ('errors' in priceLink) Object.assign(errors, priceLink.errors);
	const link = 'link' in priceLink ? priceLink.link : null;
	const problem = link ? startQuantityProblem(db, id, link) : null;
	if (problem) errors.quantity = problem;
	if (!parsed.success || Object.keys(errors).length > 0) return formFailure(errors, raw);
	const {
		openingBalance,
		settlementDay,
		settlementAccountId,
		interestRate,
		interestValidFrom,
		maturityDate,
		...rest
	} = parsed.data;
	const input = {
		...rest,
		// A loan is entered as the debt, with or without a minus sign, and always counts as one.
		openingBalanceCents:
			rest.type === 'loan' ? cents(-Math.abs(openingBalance) || 0) : openingBalance
	};
	if (input.type === 'credit_card' && settlementDay !== null) {
		if (!settlementAccountId) {
			return formFailure({ settlementAccountId: t.settlementAccountNeeded }, raw);
		}
		if (settlementAccountId === id) {
			return formFailure({ settlementAccountId: t.otherAccount }, raw);
		}
	}
	if (input.type === 'fixed_deposit' && maturityDate !== null && maturityDate <= input.openingDate)
		return formFailure({ maturityDate: t.endAfterStart }, raw);
	if (wantsNewBank) {
		// reuse a bank of the same name instead of creating a duplicate
		const existing = listBanks(db).find(
			(bank) => bank.name.toLowerCase() === newBankName.toLowerCase()
		);
		input.bankId =
			existing?.id ??
			createBank(db, {
				name: newBankName,
				short: newBankName.slice(0, 3).toUpperCase(),
				color: '#2f55d4'
			});
	}
	const today = toIsoDate();
	let accountId = id;
	if (accountId === null) accountId = createAccount(db, input);
	else updateAccount(db, accountId, input);
	if (input.type === 'asset') {
		const before = getPriceLink(db, accountId);
		savePriceLink(db, accountId, link);
		// A new linked asset starts with its value of today (until the first price: 0 €).
		if (link && id === null) {
			const saved = getPriceLink(db, accountId)!;
			const price = latestLinkedPrice(db, saved.securityId, saved.currency, today);
			const start = price ? linkedValueCents(link, price.priceEur) : null;
			if (start !== null) updateAccount(db, accountId, { ...input, openingBalanceCents: start });
		}
		// Load the price right away (in the background) when the source is new.
		if (link && before?.securityId !== getPriceLink(db, accountId)?.securityId)
			if (getSetting(db, 'price_fetch_enabled')) void refreshLinkedPrices(db, today);
	} else if (id !== null) savePriceLink(db, accountId, null);
	configureAutomation(db, accountId, { settlementDay, settlementAccountId }, today);
	if (input.type === 'fixed_deposit') setMaturityDate(db, accountId, maturityDate, today);
	// Only the first rate comes from this form, so saving it can never overwrite a later one.
	if (earnsInterest(input.type) && interestRate && listRates(db, accountId).length === 0)
		saveRate(
			db,
			accountId,
			{ validFrom: interestValidFrom ?? today, validUntil: null, rateBp: interestRate },
			today
		);
	// Whatever is due today is booked right away, not only at night.
	runAccountAutomation(db, today);
	// Assets and loans are managed on the assets page.
	if (input.type === 'asset' || input.type === 'loan') redirect(303, '/vermoegen?ok');
	redirect(303, id === null ? '/konten?ok=1' : `/konten/${id}?ok=1`);
}
