import { numberError } from '#lib/number-errors.ts';
import { z } from 'zod';
import { ACCOUNT_TYPES } from '#lib/db/schema.ts';
import {
	ASSET_UNITS,
	isMetal,
	METAL_PRICE_UNIT,
	parseFineness,
	parsePremium,
	PRICE_SOURCES,
	unitsCompatible,
	type AssetUnit,
	type PriceSource
} from '#lib/domain/asset-price.ts';
import { parseDecimal } from '#lib/money/decimal.ts';
import { DEFAULT_DECIMALS, parseQuantity } from '#lib/money/index.ts';
import type { PriceLinkInput } from './services/asset-prices.ts';
import { zCents, zCheckbox, zDate, zOptionalDate, zOptionalId, zText } from './forms.ts';
import { t } from '#lib/i18n/accounts/index.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';

/** Yearly interest in percent, e.g. "2,75" → 275 basis points. */
export const zRate = z.string().transform((value, ctx): number => {
	const bp = parseDecimal(value.replace('%', '').trim(), 2);
	if (bp === null || bp < 0 || bp > 10_000) {
		ctx.addIssue({ code: 'custom', message: t.rateNeeded });
		return z.NEVER;
	}
	return bp;
});

/** Empty = none. */
export const zOptionalRate = z.preprocess(
	(value) => (typeof value === 'string' && value.replace('%', '').trim() !== '' ? value : null),
	zRate.nullable()
);

export const accountSchema = z.object({
	name: zText('name', 60),
	bankId: zOptionalId,
	type: z.enum(ACCOUNT_TYPES, { error: () => t.typeNeeded }),
	openingBalance: zCents,
	openingDate: zDate,
	includeInNetWorth: zCheckbox,
	/** Credit cards: day of the month for the automatic debit (empty = off). */
	settlementDay: z.preprocess(
		(value) => (typeof value === 'string' && value.trim() !== '' ? Number(value) : null),
		z
			.number({ error: () => commonTexts.dayOfMonth })
			.int({ error: () => commonTexts.dayOfMonth })
			.min(1, { error: () => commonTexts.dayOfMonth })
			.max(31, { error: () => commonTexts.dayOfMonth })
			.nullable()
	),
	settlementAccountId: zOptionalId,
	/** Tagesgeld / Festgeld: the first interest rate (later ones: /konten/[id]/zinsen). */
	interestRate: zOptionalRate,
	interestValidFrom: zOptionalDate,
	/** Festgeld: end of the term (empty = open end). */
	maturityDate: zOptionalDate
});

export const bankSchema = z.object({
	name: zText('name', 60),
	short: z
		.string()
		.trim()
		.max(4, { error: () => t.maxFour })
		.transform((value) => value || null),
	color: z
		.string()
		.regex(/^#[0-9a-fA-F]{6}$/)
		.nullable()
		.catch(null)
});

const CURRENCY = /^[A-Z]{3}$/;
const TICKER = /^[A-Z0-9.=^-]{1,20}$/;

/**
 * "Sachwert" form: fixed value (null) or the link to a price. Returns field errors instead
 * when the input is incomplete.
 */
export function parsePriceLink(
	raw: Record<string, unknown>
): { link: PriceLinkInput | null } | { errors: Record<string, string> } {
	const text = (key: string) => (typeof raw[key] === 'string' ? (raw[key] as string).trim() : '');
	if (text('valuation') !== 'price') return { link: null };
	const errors: Record<string, string> = {};
	const source = text('priceSource') as PriceSource;
	if (!PRICE_SOURCES.includes(source)) errors.priceSource = t.sourceNeeded;
	const metal = PRICE_SOURCES.includes(source) && isMetal(source);
	const ticker = text('ticker').toUpperCase();
	const currency = text('tickerCurrency').toUpperCase() || 'EUR';
	if (!metal && !TICKER.test(ticker)) errors.ticker = t.tickerNeeded;
	if (!metal && !CURRENCY.test(currency)) errors.tickerCurrency = t.currencyNeeded;
	const quantity = parseQuantity(text('quantity'), DEFAULT_DECIMALS);
	if (quantity === null || quantity <= 0n)
		errors.quantity = numberError(text('quantity'), t.quantityNeeded);
	const unit = text('unit') as AssetUnit;
	if (!ASSET_UNITS.includes(unit)) errors.unit = t.unitNeeded;
	const priceUnit = metal ? METAL_PRICE_UNIT : (text('priceUnit') as AssetUnit);
	if (!ASSET_UNITS.includes(priceUnit)) errors.priceUnit = t.unitNeeded;
	else if (ASSET_UNITS.includes(unit) && !unitsCompatible(unit, priceUnit))
		errors.unit = metal ? t.metalUnit : t.noWeight;
	const fineness = parseFineness(text('fineness'));
	if (fineness === undefined) errors.fineness = t.finenessNeeded;
	const premium = parsePremium(text('premium'));
	if (premium === undefined)
		errors.premium = numberError(text('premium').replace('%', ''), t.percentNeeded);
	if (Object.keys(errors).length > 0) return { errors };
	return {
		link: {
			source,
			ticker: metal ? null : ticker,
			currency: metal ? 'USD' : currency,
			quantity: quantity!,
			unit,
			priceUnit,
			finenessE4: fineness ?? null,
			premiumBp: premium!
		}
	};
}
