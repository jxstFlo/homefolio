import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { implausibleDate, isIsoDate, isPlausibleDate } from '#lib/dates.ts';
import { t } from '#lib/i18n/forms/index.ts';
import { numberError } from '#lib/number-errors.ts';
import { isUuid } from '#lib/ids.ts';
import { MAX_AMOUNT_CENTS, parseCents, parsePrice, parseQuantity } from '#lib/money/index.ts';
import type { Cents, Price, Quantity } from '#lib/money/index.ts';

/** Turns FormData into a plain object. Fields that occur several times become arrays. */
export function formObject(form: FormData): Record<string, string | string[]> {
	const result: Record<string, string | string[]> = {};
	for (const [key, value] of form.entries()) {
		if (typeof value !== 'string') continue;
		const existing = result[key];
		if (existing === undefined) result[key] = value;
		else if (Array.isArray(existing)) existing.push(value);
		else result[key] = [existing, value];
	}
	return result;
}

/** First error message per field, for showing next to the inputs. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
	const errors: Record<string, string> = {};
	for (const issue of error.issues) {
		const key = issue.path.length > 0 ? String(issue.path[0]) : '_form';
		errors[key] ??= issue.message;
	}
	return errors;
}

const trimmed = z.string().trim();
const emptyToNull = (value: unknown) =>
	typeof value === 'string' && value.trim() === '' ? null : value;

// The schemas live as long as the server, so every message is a function: it is looked up when the
// input is checked, in the language of that request.
const tooLong = (max: number) => ({ error: () => t.tooLong(max) });

/** A required text; `missing` says what to ask for when it is empty. */
export const zText = (missing: keyof typeof t.missing, max = 120) =>
	trimmed.min(1, { error: () => t.missing[missing] }).max(max, tooLong(max));

export const zOptionalText = (max = 200) =>
	z.preprocess(emptyToNull, trimmed.max(max, tooLong(max)).nullable().default(null));

export const zId = z.string().refine(isUuid, { error: () => t.choose });

export const zOptionalId = z.preprocess(emptyToNull, zId.nullable().default(null));

export const zDate = z.string().refine(isPlausibleDate, {
	// "26" instead of "2026" arrives as year 0026
	error: ({ input }) =>
		isIsoDate(input) || /^0\d{3}-/.test(String(input)) ? implausibleDate() : t.date
});

export const zOptionalDate = z.preprocess(emptyToNull, zDate.nullable().default(null));

export const zCheckbox = z.preprocess((value) => value === 'on' || value === 'true', z.boolean());

/** An amount typed in the notation of the current language ("1.234,56") → cents. */
export const zCents = z.string().transform((value, ctx): Cents => {
	const cents = parseCents(value);
	if (cents === null) {
		ctx.addIssue({ code: 'custom', message: t.amount });
		return z.NEVER;
	}
	if (Math.abs(cents) > MAX_AMOUNT_CENTS) {
		ctx.addIssue({ code: 'custom', message: t.amountTooLarge });
		return z.NEVER;
	}
	return cents;
});

export const zPositiveCents = zCents.refine((value) => value > 0, {
	error: () => t.amountNotPositive
});

export const zOptionalCents = z.preprocess(emptyToNull, zCents.nullable().default(null));

/** Up to 18 decimals here; the security decides how many are allowed (see services). */
export const zQuantity = z.string().transform((value, ctx): Quantity => {
	const quantity = parseQuantity(value);
	if (quantity === null) {
		ctx.addIssue({ code: 'custom', message: numberError(value, t.quantity) });
		return z.NEVER;
	}
	return quantity;
});

export const zOptionalQuantity = z.preprocess(emptyToNull, zQuantity.nullable().default(null));

export const zPrice = z.string().transform((value, ctx): Price => {
	const price = parsePrice(value);
	if (price === null) {
		ctx.addIssue({ code: 'custom', message: numberError(value, t.price) });
		return z.NEVER;
	}
	return price;
});

export const zOptionalPrice = z.preprocess(emptyToNull, zPrice.nullable().default(null));

export const zColor = z
	.string()
	.regex(/^#[0-9a-fA-F]{6}$/, { error: () => t.color })
	.transform((value) => value.toLowerCase());

export type FormValues = Record<string, string | string[]>;

/** Uniform failure result for form actions: messages per field plus the typed values. */
export function formFailure(errors: Record<string, string>, values: FormValues = {}, status = 400) {
	return fail(status, { errors, values });
}
