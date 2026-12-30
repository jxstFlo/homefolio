import { z } from 'zod';
import { INTERVALS } from '#lib/db/schema.ts';
import {
	zCheckbox,
	zDate,
	zId,
	zOptionalDate,
	zOptionalId,
	zOptionalText,
	zPositiveCents,
	zText
} from './forms.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t as bookingsTexts } from '#lib/i18n/bookings/index.ts';
import { t } from '#lib/i18n/standingOrders/index.ts';

const zDayOfMonth = z.preprocess(
	(value) => (typeof value === 'string' && value.trim() === '' ? null : Number(value)),
	z
		.number()
		.int()
		.min(1, { error: () => commonTexts.dayOfMonth })
		.max(31, { error: () => commonTexts.dayOfMonth })
		.nullable()
);

export const recurringSchema = z
	.object({
		name: zText('name', 60),
		type: z.enum(['expense', 'income', 'transfer']),
		accountId: zId,
		toAccountId: zOptionalId,
		amount: zPositiveCents,
		categoryId: zOptionalId,
		payee: zOptionalText(120),
		interval: z.enum(INTERVALS),
		dayOfMonth: zDayOfMonth,
		startDate: zDate,
		endDate: zOptionalDate,
		isSubscription: zCheckbox,
		cancelByDate: zOptionalDate,
		active: zCheckbox
	})
	.superRefine((data, ctx) => {
		if (data.type === 'transfer') {
			if (!data.toAccountId)
				ctx.addIssue({
					code: 'custom',
					path: ['toAccountId'],
					message: bookingsTexts.targetNeeded
				});
			else if (data.toAccountId === data.accountId) {
				ctx.addIssue({
					code: 'custom',
					path: ['toAccountId'],
					message: bookingsTexts.sameAccounts
				});
			}
		}
		if (data.endDate && data.endDate < data.startDate) {
			ctx.addIssue({ code: 'custom', path: ['endDate'], message: t.endBeforeStart });
		}
	});
