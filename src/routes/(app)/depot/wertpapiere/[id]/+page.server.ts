import { error, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { SECURITY_KINDS } from '#lib/db/schema.ts';
import { toIsoDate } from '#lib/dates.ts';
import { SECURITY_KIND_LABELS } from '#lib/domain/portfolio.ts';
import { TAX_CLASSES } from '#lib/domain/tax-rules.ts';
import { cents, quantity, ratioBp } from '#lib/money/index.ts';
import { yahooAdapter } from '#lib/prices/yahoo.ts';
import { getDb } from '#lib/server/db.ts';
import { listAccounts } from '#lib/server/services/accounts.ts';
import {
	fieldErrors,
	formFailure,
	formObject,
	zCheckbox,
	zDate,
	zPrice,
	zText
} from '#lib/server/forms.ts';
import {
	createSecurity,
	deletePrice,
	deleteSecurity,
	getSecurity,
	listPositions,
	listPrices,
	listTrades,
	PortfolioError,
	setPrice,
	updateSecurity
} from '#lib/server/services/portfolio.ts';
import { suggestTaxClass } from '#lib/server/services/tax.ts';
import { fetchFxRates, fetchPricesFor } from '#lib/server/services/price-fetch.ts';
import { getSetting } from '#lib/server/settings.ts';
import { geoKey, geoName } from '#lib/domain/geo.ts';
import { getWeights, setWeights } from '#lib/server/services/analysis.ts';
import {
	compositionView,
	describeRefresh,
	refreshFundData,
	setIndexKey
} from '#lib/server/services/fund-data.ts';
import { INDICES } from '#lib/data/indices.ts';
import { ALLOCATION_DIMENSIONS, type AllocationDimension } from '#lib/db/schema.ts';
import { parseWeights } from '#lib/domain/performance.ts';
import { formatDecimal } from '#lib/money/decimal.ts';

import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/securities/index.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t as insightsTexts } from '#lib/i18n/insights/index.ts';

const weightsText = (weights: { key: string; weightBp: number }[]) =>
	weights
		.map((w) => `${geoName(w.key)} ${formatDecimal(w.weightBp, 2, { minDecimals: 0 })}`)
		.join(', ');

/** Field names of the own split per dimension. */
const WEIGHT_FIELDS: Record<AllocationDimension, string> = {
	region: 'regions',
	country: 'countries',
	sector: 'sectors',
	currency: 'currencies',
	asset_class: 'assetClasses'
};
const indexOptions = () => INDICES.map((index) => ({ value: index.key, label: index.name }));

const upper = (max: number) =>
	z
		.string()
		.trim()
		.max(max)
		.transform((value) => (value ? value.toUpperCase() : null));

export const _securitySchema = z.object({
	name: zText('name', 80),
	isin: upper(12).refine((v) => v === null || /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(v), {
		error: () => t.isinLength
	}),
	symbol: upper(20),
	kind: z.enum(SECURITY_KINDS),
	currency: z
		.string()
		.trim()
		.toUpperCase()
		.regex(/^[A-Z]{3}$/, { error: () => t.currencyCode }),
	priceFetch: zCheckbox,
	/** empty: usual decimals of the kind (shares 6, crypto 8) */
	quantityDecimals: z
		.string()
		.trim()
		.optional()
		.transform((value) => (value ? Number(value) : undefined))
		.refine(
			(value) => value === undefined || (Number.isInteger(value) && value >= 0 && value <= 18),
			{ error: () => t.decimalsRange }
		),
	/** empty: suggested by the app; missing (kind without a choice): none */
	taxClass: z.enum(TAX_CLASSES).nullable().catch(null)
});

const priceSchema = z.object({
	date: zDate,
	close: zPrice.refine((v) => v > 0, { error: () => t.pricePositive })
});

export const load: PageServerLoad = ({ params, url }) => {
	const db = getDb();
	const kinds = Object.entries(SECURITY_KIND_LABELS).map(([value, label]) => ({ value, label }));
	if (params.id === 'neu') {
		return {
			security: null,
			kinds,
			today: toIsoDate(),
			prices: [],
			chart: [],
			trades: [],
			weights: {} as Record<string, string>,
			composition: null,
			indexOptions: indexOptions(),
			fundDataEnabled: false,
			position: null,
			notice: null,
			fetchEnabled: true
		};
	}
	const security = getSecurity(db, params.id);
	if (!security) error(404, commonTexts.securityMissing);
	const prices = listPrices(db, security.id);
	const trades = listTrades(db, { securityId: security.id });
	const positions = listPositions(db).filter((p) => p.securityId === security.id);
	const accountNames = new Map(
		listAccounts(db, { includeArchived: true }).map((account) => [account.id, account.name])
	);
	return {
		security: { ...security, suggestedTaxClass: suggestTaxClass(db, security).taxClass },
		kinds,
		today: toIsoDate(),
		notice: url.searchParams.get('hinweis'),
		fetchEnabled: getSetting(db, 'price_fetch_enabled'),
		prices: prices.slice(0, 10),
		// Chart in the security's own currency (scale of `Price`), oldest first.
		chart: prices.map((p) => ({ date: p.date, valueCents: Number(p.close) })).reverse(),
		trades,
		weights: Object.fromEntries(
			ALLOCATION_DIMENSIONS.map((d) => [
				WEIGHT_FIELDS[d],
				weightsText(getWeights(db, security.id, d))
			])
		) as Record<string, string>,
		composition: compositionView(db, security, toIsoDate()),
		indexOptions: indexOptions(),
		fundDataEnabled: getSetting(db, 'fund_data_enabled'),
		position:
			positions.length > 0
				? {
						quantity: quantity(positions.reduce((sum, p) => sum + p.quantity, 0n)),
						valueCents: positions.reduce((sum, p) => sum + p.valueCents, 0),
						costCents: positions.reduce((sum, p) => sum + p.costCents, 0),
						gainCents: positions.reduce((sum, p) => sum + p.gainCents, 0),
						gainBp: ratioBp(
							cents(positions.reduce((sum, p) => sum + p.gainCents, 0)),
							cents(positions.reduce((sum, p) => sum + p.costCents, 0))
						),
						/** Where the shares or coins are. */
						depots: positions
							.filter((p) => p.quantity > 0n)
							.map((p) => ({
								id: p.accountId,
								name: accountNames.get(p.accountId) ?? '?',
								quantity: p.quantity
							})),
						realizedCents: positions.reduce((sum, p) => sum + p.realizedCents, 0),
						dividendsCents: positions.reduce((sum, p) => sum + p.dividendsCents, 0)
					}
				: null
	};
};

export const actions: Actions = {
	save: async ({ request, params }) => {
		const raw = formObject(await request.formData());
		const parsed = _securitySchema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		const db = getDb();
		let id = params.id;
		try {
			if (params.id === 'neu') id = createSecurity(db, parsed.data);
			else updateSecurity(db, params.id, parsed.data);
		} catch (e) {
			if (e instanceof PortfolioError) return formFailure(e.errors, raw);
			throw e;
		}
		redirect(303, `/depot/wertpapiere/${id}?hinweis=gespeichert`);
	},
	price: async ({ request, params }) => {
		const raw = formObject(await request.formData());
		const parsed = priceSchema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		setPrice(getDb(), params.id, parsed.data.date, parsed.data.close, 'manual');
		redirect(303, `/depot/wertpapiere/${params.id}?hinweis=kurs`);
	},
	deletePrice: async ({ request, params }) => {
		const date = zDate.safeParse((await request.formData()).get('date'));
		if (date.success) deletePrice(getDb(), params.id, date.data);
		redirect(303, `/depot/wertpapiere/${params.id}`);
	},
	/** Fetches public prices for this security right now (the nightly job does the same). */
	fetch: async ({ params }) => {
		const db = getDb();
		const security = getSecurity(db, params.id);
		if (!security) error(404, commonTexts.securityMissing);
		if (!getSetting(db, 'price_fetch_enabled')) {
			return formFailure({ fetch: t.fetchOff });
		}
		try {
			if (security.currency !== 'EUR') await fetchFxRates(db);
			const saved = await fetchPricesFor(db, security, yahooAdapter(), toIsoDate());
			if (saved === 0) return formFailure({ fetch: t.nothingDelivered });
		} catch (e) {
			return formFailure({
				fetch: t.fetchFailed(e instanceof Error ? e.message : String(e))
			});
		}
		redirect(303, `/depot/wertpapiere/${params.id}?hinweis=abruf`);
	},
	/**
	 * The split of a fund: its index (or none) and your own figures per dimension, e.g.
	 * "USA 60, Europa 40". Your own figures always win over provider and index data.
	 */
	weights: async ({ request, params }) => {
		const form = await request.formData();
		const errors: Record<string, string> = {};
		const parsed = new Map<AllocationDimension, { key: string; weightBp: number }[]>();
		for (const dimension of ALLOCATION_DIMENSIONS) {
			const field = WEIGHT_FIELDS[dimension];
			const result = parseWeights(String(form.get(field) ?? ''));
			if ('error' in result) errors[field] = result.error;
			else
				parsed.set(
					dimension,
					result.weights.map((w) => ({ ...w, key: geoKey(w.key) }))
				);
		}
		const indexKey = String(form.get('indexKey') ?? '');
		if (indexKey && indexKey !== 'none' && !INDICES.some((index) => index.key === indexKey))
			errors.indexKey = t.unknownIndex;
		if (Object.keys(errors).length > 0) return formFailure(errors, formObject(form));
		const db = getDb();
		if (!getSecurity(db, params.id)) error(404, commonTexts.securityMissing);
		db.transaction(() => {
			for (const [dimension, weights] of parsed) setWeights(db, params.id, dimension, weights);
			setIndexKey(db, params.id, indexKey || null);
		});
		redirect(303, `/depot/wertpapiere/${params.id}?hinweis=gespeichert`);
	},
	/** Downloads the provider's holdings of this fund now (only its ISIN is sent). */
	fundData: async ({ params }) => {
		const db = getDb();
		if (!getSetting(db, 'fund_data_enabled'))
			return formFailure({
				fetch: insightsTexts.providerOff
			});
		const result = await refreshFundData(db, { securityIds: [params.id] });
		if (result.updated.length === 0)
			return formFailure({
				fetch:
					result.failed.length > 0
						? t.fundFailed(result.failed[0].error)
						: t.noProvider(describeRefresh(result))
			});
		redirect(303, `/depot/wertpapiere/${params.id}?hinweis=zusammensetzung`);
	},
	delete: ({ params }) => {
		try {
			deleteSecurity(getDb(), params.id);
		} catch (e) {
			if (e instanceof PortfolioError) return formFailure(e.errors);
			throw e;
		}
		redirect(303, '/depot/wertpapiere?ok');
	}
};
