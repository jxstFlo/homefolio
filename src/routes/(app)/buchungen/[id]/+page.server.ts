import { error, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/db.ts';
import { notifyAfterBooking } from '#lib/server/push/after-booking.ts';
import { formFailure } from '#lib/server/forms.ts';
import { getAccount } from '#lib/server/services/accounts.ts';
import { getCategory } from '#lib/server/services/categories.ts';
import { createTemplate } from '#lib/server/services/templates.ts';
import {
	deleteTransaction,
	getTransaction,
	TransactionValidationError,
	updateTransaction
} from '#lib/server/services/transactions.ts';
import {
	parseTransactionForm,
	transactionFormOptions,
	valuesFromTransaction
} from '#lib/server/transaction-form.ts';
import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/bookings/index.ts';

export const load: PageServerLoad = ({ params }) => {
	const db = getDb();
	const detail = getTransaction(db, params.id);
	if (!detail) error(404, t.notFound);
	// A transfer is always edited through its outgoing side.
	if (detail.id !== params.id) redirect(303, `/buchungen/${detail.id}`);

	const options = transactionFormOptions(db);
	// An archived account must stay selectable for its existing bookings.
	for (const id of [detail.accountId, detail.toAccountId]) {
		if (id && !options.accounts.some((account) => account.id === id)) {
			const account = getAccount(db, id);
			if (account) options.accounts.push({ id: account.id, name: `${account.name} (archiviert)` });
		}
	}
	return {
		values: valuesFromTransaction(detail),
		...options,
		readOnly:
			detail.type === 'adjustment'
				? ('adjustment' as const)
				: detail.tradeId
					? ('trade' as const)
					: null,
		signedAmountCents: detail.signedAmountCents,
		date: detail.date,
		note: detail.note,
		tradeId: detail.tradeId,
		fromRecurring: detail.recurringId !== null
	};
};

export const actions: Actions = {
	save: async ({ request, params }) => {
		const parsed = parseTransactionForm(await request.formData());
		if (!parsed.ok) return formFailure(parsed.errors);
		try {
			updateTransaction(getDb(), params.id, parsed.input);
			notifyAfterBooking(getDb());
		} catch (e) {
			if (e instanceof TransactionValidationError) return formFailure(e.errors);
			throw e;
		}
		redirect(303, '/buchungen?ok=gespeichert');
	},
	/** "Als Vorlage speichern": turns this booking into a favourite for the quick entry. */
	template: ({ params }) => {
		const db = getDb();
		const detail = getTransaction(db, params.id);
		if (!detail || detail.type === 'transfer' || detail.type === 'adjustment') {
			return formFailure({ _form: t.noTemplatePossible });
		}
		const category = detail.categoryId ? getCategory(db, detail.categoryId) : undefined;
		createTemplate(db, {
			name: (detail.payee ?? category?.name ?? t.template).slice(0, 40),
			type: detail.type,
			accountId: detail.accountId,
			categoryId: detail.categoryId,
			amountCents: detail.amountCents,
			payee: detail.payee
		});
		redirect(303, '/vorlagen?ok');
	},
	delete: ({ params }) => {
		const db = getDb();
		const detail = getTransaction(db, params.id);
		if (detail?.tradeId)
			return formFailure({
				_form: t.belongsToTrade
			});
		deleteTransaction(db, params.id);
		redirect(303, `/buchungen?geloescht=${params.id}`);
	}
};
