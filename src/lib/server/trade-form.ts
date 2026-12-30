import { z } from 'zod';
import { TRADE_TYPES } from '#lib/db/schema.ts';
import { cents, MAX_AMOUNT_CENTS, VALUE_DIVISOR } from '#lib/money/index.ts';
import {
	zDate,
	zId,
	zOptionalCents,
	zOptionalId,
	zOptionalPrice,
	zOptionalQuantity,
	zOptionalText
} from './forms.ts';
import { t } from '#lib/i18n/trades/index.ts';

export const tradeSchema = z
	.object({
		type: z.enum(TRADE_TYPES),
		accountId: zId,
		securityId: zOptionalId,
		date: zDate,
		quantity: zOptionalQuantity,
		price: zOptionalPrice,
		amount: zOptionalCents,
		fees: zOptionalCents,
		taxes: zOptionalCents,
		splitRatio: zOptionalText(20),
		note: zOptionalText(300),
		cashAccountId: zOptionalId
	})
	.refine(
		({ quantity, price }) =>
			quantity === null ||
			price === null ||
			quantity * price <= BigInt(MAX_AMOUNT_CENTS) * VALUE_DIVISOR,
		{ path: ['quantity'], error: () => t.tooMuch }
	)
	.transform((data) => ({
		type: data.type,
		accountId: data.accountId,
		securityId: data.securityId,
		date: data.date,
		quantity: data.quantity,
		price: data.price,
		amountCents: data.amount,
		feesCents: data.fees ?? cents(0),
		taxesCents: data.taxes ?? cents(0),
		splitRatio: data.splitRatio,
		note: data.note,
		cashAccountId: data.cashAccountId
	}));
