import { error, redirect } from '@sveltejs/kit';
import { toIsoDate } from '#lib/dates.ts';
import { ACCOUNT_TYPE_LABELS } from '#lib/domain/accounts.ts';
import { earnsInterest, nextRateChange, rateOn } from '#lib/domain/interest.ts';
import { groupByDay } from '#lib/domain/transactions.ts';
import { cents } from '#lib/money/index.ts';
import { getDb } from '#lib/server/db.ts';
import { formFailure } from '#lib/server/forms.ts';
import {
	AccountError,
	deleteAccount,
	getAccount,
	getBank,
	setAccountArchived
} from '#lib/server/services/accounts.ts';
import { availableOnDays, upcomingDays } from '#lib/server/services/available.ts';
import { interestOutlook, listRates, maturityOutlook } from '#lib/server/services/interest.ts';
import { accountSeries } from '#lib/server/services/snapshots.ts';
import { accountValues } from '#lib/server/services/networth.ts';
import { dayTotal, listTransactions } from '#lib/server/services/transactions.ts';
import type { Actions, PageServerLoad } from './$types';
import { t } from '#lib/i18n/common/index.ts';

export const load: PageServerLoad = ({ params }) => {
	const db = getDb();
	const account = getAccount(db, params.id);
	if (!account) error(404, t.accountMissing);
	const bank = account.bankId ? getBank(db, account.bankId) : undefined;
	const today = toIsoDate();
	const valueCents = accountValues(db, today).get(account.id) ?? cents(0);
	const { rows, hasMore } = listTransactions(db, { accountId: account.id, to: today }, 10);
	const groups = groupByDay(rows);
	// the oldest day may go on beyond the ten bookings
	const oldest = groups.at(-1);
	if (hasMore && oldest) oldest.sumCents = dayTotal(db, { accountId: account.id }, oldest.date);
	const { word, availableOn } = availableOnDays(
		db,
		account.id,
		groups.map((group) => group.date)
	);
	const rates = earnsInterest(account.type) ? listRates(db, account.id) : null;
	return {
		account: {
			id: account.id,
			name: account.name,
			type: account.type,
			typeLabel: ACCOUNT_TYPE_LABELS[account.type],
			bankName: bank?.name ?? null,
			bankShort: bank?.short ?? null,
			bankColor: bank?.color ?? null,
			includeInNetWorth: account.includeInNetWorth,
			archived: account.archivedAt !== null,
			valueCents,
			nextSettlementDate: account.nextSettlementDate,
			interest: rates && {
				rateBp: rateOn(rates, today),
				next: nextRateChange(rates, today),
				dueDate: interestOutlook(db, account)?.dueDate ?? null
			},
			maturity: maturityOutlook(db, account)
		},
		today,
		history: accountSeries(db, account.id, today, valueCents),
		recent: groups.map((group) => ({
			...group,
			availableCents: availableOn[group.date] ?? null
		})),
		upcoming: upcomingDays(db, account.id, today),
		word,
		hasMore
	};
};

export const actions: Actions = {
	archive: ({ params }) => {
		setAccountArchived(getDb(), params.id, true);
		redirect(303, '/konten?ok=1');
	},
	unarchive: ({ params }) => {
		setAccountArchived(getDb(), params.id, false);
		redirect(303, `/konten/${params.id}?ok=1`);
	},
	delete: ({ params }) => {
		try {
			deleteAccount(getDb(), params.id);
		} catch (e) {
			if (e instanceof AccountError) return formFailure({ _form: e.message });
			throw e;
		}
		redirect(303, '/konten?ok=1');
	}
};
