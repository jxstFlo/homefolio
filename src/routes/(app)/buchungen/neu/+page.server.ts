import { redirect } from '@sveltejs/kit';
import { toIsoDate } from '#lib/dates.ts';
import { isUuid } from '#lib/ids.ts';
import { formatCents } from '#lib/money/index.ts';
import { getDb } from '#lib/server/db.ts';
import { notifyAfterBooking } from '#lib/server/push/after-booking.ts';
import { formFailure } from '#lib/server/forms.ts';
import {
	getTemplate,
	listTemplatesByUse,
	recordTemplateUse,
	templateAccountId
} from '#lib/server/services/templates.ts';
import {
	createTransaction,
	getTransaction,
	TransactionValidationError
} from '#lib/server/services/transactions.ts';
import { afterWalletBooking, openWalletPayment } from '#lib/server/services/wallet-payments.ts';
import {
	emptyTransactionValues,
	parseTransactionForm,
	transactionFormOptions,
	valuesFromTransaction
} from '#lib/server/transaction-form.ts';
import type { Actions, PageServerLoad } from './$types';
import { t as bookingsTexts } from '#lib/i18n/bookings/index.ts';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	let values = emptyTransactionValues(db);

	// "Duplizieren": start from an existing booking, dated today.
	const copyId = url.searchParams.get('kopie');
	const original = copyId && isUuid(copyId) ? getTransaction(db, copyId) : undefined;
	if (original && original.type !== 'adjustment') {
		values = { ...valuesFromTransaction(original), id: '', date: toIsoDate() };
	}

	// A template without an amount only prefills the form.
	const templateId = url.searchParams.get('vorlage');
	const template = templateId && isUuid(templateId) ? getTemplate(db, templateId) : undefined;
	if (template) {
		values = {
			...values,
			type: template.type,
			accountId: templateAccountId(db, template) ?? values.accountId,
			categoryId: template.categoryId ?? '',
			payee: template.payee ?? template.name,
			amount:
				template.amountCents !== null ? formatCents(template.amountCents, { symbol: false }) : ''
		};
	}

	// A payment with the phone that the app could not book by itself. The booking gets the id of the
	// payment, so it is settled with it.
	const paymentId = url.searchParams.get('zahlung');
	const payment = paymentId && isUuid(paymentId) ? openWalletPayment(db, paymentId) : undefined;
	if (payment) {
		values = {
			...values,
			id: payment.id,
			// no guess here: the app remembers the account for this card
			accountId: payment.accountId ?? '',
			date: payment.date ?? values.date,
			amount:
				payment.amountCents !== null ? formatCents(payment.amountCents, { symbol: false }) : '',
			categoryId: payment.categoryId ?? '',
			payee: payment.payee ?? '',
			note: payment.issue === 'currency' ? bookingsTexts.paid(payment.amountText) : ''
		};
	}

	return {
		values,
		isPayment: !!payment,
		isCopy: !!original,
		/** Changes whenever the prefilled values change, so the form starts fresh. */
		formKey: `${copyId ?? ''}:${templateId ?? ''}:${paymentId ?? ''}`,
		templates: listTemplatesByUse(db).map((t) => ({
			id: t.id,
			name: t.name,
			type: t.type,
			amountCents: t.amountCents,
			categoryId: t.categoryId,
			accountId: templateAccountId(db, t),
			payee: t.payee
		})),
		...transactionFormOptions(db)
	};
};

export const actions: Actions = {
	save: async ({ request }) => {
		const formData = await request.formData();
		const parsed = parseTransactionForm(formData);
		if (!parsed.ok) return formFailure(parsed.errors);
		const templateId = formData.get('templateId');
		try {
			const { id } = createTransaction(getDb(), {
				...parsed.input,
				source: isUuid(templateId) ? 'template' : 'quick'
			});
			afterWalletBooking(getDb(), id);
			if (isUuid(templateId)) recordTemplateUse(getDb(), templateId);
			notifyAfterBooking(getDb());
		} catch (e) {
			if (e instanceof TransactionValidationError) return formFailure(e.errors);
			throw e;
		}
		// "Weiter": straight on to the next booking
		if (formData.get('next')) redirect(303, '/buchungen/neu?ok=gespeichert');
		redirect(303, '/buchungen?ok=gespeichert');
	}
};
