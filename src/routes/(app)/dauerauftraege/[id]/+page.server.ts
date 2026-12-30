import { error, redirect } from '@sveltejs/kit';
import { toIsoDate } from '#lib/dates.ts';
import { isUuid } from '#lib/ids.ts';
import { getDb } from '#lib/server/db.ts';
import { fieldErrors, formFailure, formObject } from '#lib/server/forms.ts';
import { recurringSchema } from '#lib/server/recurring-form.ts';
import {
	createRecurring,
	deleteRecurring,
	getRecurring,
	runRecurring,
	updateRecurring
} from '#lib/server/services/recurring.ts';
import { getSetting } from '#lib/server/settings.ts';
import { transactionFormOptions } from '#lib/server/transaction-form.ts';
import type { Actions, PageServerLoad } from './$types';
import { t as amountsTexts } from '#lib/i18n/amounts/index.ts';

/** "Wiederholen" in the booking form: a new standing order with the booking's details. */
function prefillFromQuery(query: URLSearchParams) {
	const text = (key: string, max: number) => query.get(key)?.trim().slice(0, max) || undefined;
	const id = (key: string) => {
		const value = query.get(key);
		return isUuid(value) ? value : undefined;
	};
	const type = query.get('art');
	const amount = Number(query.get('betrag'));
	const date = query.get('datum');
	return {
		type: type === 'income' || type === 'transfer' || type === 'expense' ? type : undefined,
		name: text('name', 60),
		payee: text('empfaenger', 120),
		accountId: id('konto'),
		toAccountId: id('zielkonto'),
		categoryId: id('kategorie'),
		amountCents: Number.isSafeInteger(amount) && amount > 0 ? amount : undefined,
		startDate: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined
	};
}

export const load: PageServerLoad = ({ params, url }) => {
	const db = getDb();
	const options = transactionFormOptions(db);
	if (params.id === 'neu') {
		return {
			item: null,
			prefill: prefillFromQuery(url.searchParams),
			today: toIsoDate(),
			...options
		};
	}
	const item = getRecurring(db, params.id);
	if (!item) error(404, amountsTexts.orderNotFound);
	return { item, prefill: null, today: toIsoDate(), ...options };
};

export const actions: Actions = {
	save: async ({ request, params }) => {
		const raw = formObject(await request.formData());
		const parsed = recurringSchema.safeParse(raw);
		if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
		const { amount, ...rest } = parsed.data;
		const input = { ...rest, amountCents: amount };
		const db = getDb();
		const today = toIsoDate();
		if (params.id === 'neu') createRecurring(db, input);
		else updateRecurring(db, params.id, input, today);
		// Whatever is due today (or was missed) is handled right away, not only at night.
		runRecurring(db, today, getSetting(db, 'recurring_auto_book'));
		redirect(303, '/dauerauftraege?ok');
	},
	delete: ({ params }) => {
		deleteRecurring(getDb(), params.id);
		redirect(303, '/dauerauftraege?ok');
	}
};
