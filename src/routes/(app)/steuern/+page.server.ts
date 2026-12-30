import { toIsoDate } from '#lib/dates.ts';
import { saverAllowance } from '#lib/domain/tax-rules.ts';
import { sumCents } from '#lib/money/index.ts';
import { getDb } from '#lib/server/db.ts';
import { interestCategory } from '#lib/server/services/categories.ts';
import { bankTaxYear, readTaxSettings } from '#lib/server/services/tax-settings.ts';
import {
	advancePreview,
	advanceYear,
	bankYears,
	loadTaxData,
	privateSalesOf
} from '#lib/server/services/tax.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const today = toIsoDate();
	const currentYear = Number(today.slice(0, 4));
	const tax = loadTaxData(db, readTaxSettings(db), today);

	// next year too: the Freistellungsauftrag for it is often changed in December
	const asked = Number(url.searchParams.get('jahr') ?? currentYear);
	const year = Number.isInteger(asked)
		? Math.min(Math.max(asked, tax.firstYear), currentYear + 1)
		: currentYear;

	const rows = bankYears(tax, year);
	const usedBanks = new Set([...tax.accounts.values()].map((account) => account.bankId));
	const banks = tax.banks
		.filter((bank) => (bank.id !== null && usedBanks.has(bank.id)) || find(bank.id))
		.map((bank) => {
			const row = find(bank.id);
			const entered = bank.id ? bankTaxYear(db, bank.id, year) : null;
			return {
				id: bank.id,
				name: bank.name,
				allowanceCents: entered?.allowanceCents ?? null,
				entered: entered?.allowanceSince !== null && entered !== null,
				usedCents: row?.assessment.allowanceUsedCents ?? 0,
				leftCents: row?.assessment.allowanceLeftCents ?? entered?.allowanceCents ?? 0,
				taxCents: row?.assessment.tax.totalCents ?? 0
			};
		});
	function find(bankId: string | null) {
		return rows.find((row) => row.bankId === bankId);
	}

	const sum = (pick: (row: (typeof rows)[number]) => number) =>
		sumCents(rows.map((row) => pick(row) as (typeof rows)[number]['allowanceCents']));
	const advance = advancePreview(db, tax, advanceYear(today));

	return {
		today,
		year,
		currentYear,
		firstYear: tax.firstYear,
		advance: {
			year: advance.year,
			dueDate: advance.dueDate,
			hasFunds: advance.depots.length > 0,
			taxCents: advance.taxCents,
			amountCents: advance.amountCents,
			missing: advance.missing.length,
			estimatedRate: advance.baseRate.source === 'estimate',
			depots: advance.depots.map((depot) => ({
				id: depot.accountId,
				name: depot.accountName,
				taxCents: depot.taxCents,
				amountCents: depot.amountCents,
				settlement: depot.settlement
			}))
		},
		banks,
		interestCategory: interestCategory(db)?.name ?? null,
		allowanceSumCents: sum((row) => row.allowanceCents),
		allowanceLimitCents: saverAllowance(year),
		totals: {
			interestCents: sum((row) => row.income.interestCents),
			interestTaxCents: sum((row) => row.taxBySource.interestCents),
			dividendsCents: sum((row) => row.income.dividendsGrossCents),
			dividendsTaxCents: sum((row) => row.taxBySource.dividendsCents),
			salesCents: sum((row) => row.income.salesGrossCents),
			salesTaxCents: sum((row) => row.taxBySource.salesCents),
			advanceCents: sum((row) => row.income.advanceCents),
			advanceTaxCents: sum((row) => row.taxBySource.advanceCents),
			otherCents: sum((row) => row.income.otherCents),
			otherTaxCents: sum((row) => row.taxBySource.otherCents),
			taxCents: sum((row) => row.assessment.tax.totalCents),
			lossesCents: sum(
				(row) => row.assessment.losses.generalCents + row.assessment.losses.sharesCents
			)
		},
		privateSales: privateSalesOf(tax, year),
		churchRate: tax.settings.churchRate,
		/** Held funds whose kind the app could only guess. */
		unsure: tax.securities
			.filter((item) => !item.taxClassSure && item.history.lots.some((lot) => lot.quantity > 0n))
			.map((item) => ({
				id: item.security.id,
				name: item.security.name,
				taxClass: item.taxClass
			}))
	};
};
