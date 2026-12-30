/** What the user enters for the tax estimate: Freistellungsaufträge, church tax, Basiszins. */
import { eq, isNull } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { bankTaxYears, banks, securities } from '#lib/db/schema.ts';
import type { ChurchRate } from '#lib/domain/tax-rules.ts';
import { uuidv7 } from '#lib/ids.ts';
import { ZERO_CENTS, type Cents } from '#lib/money/index.ts';
import { getSetting, setSetting } from '#lib/server/settings.ts';
import type { TaxSettings } from './tax.ts';

/** Highest Sparer-Pauschbetrag (couples) – no bank accepts more. */
export const MAX_ALLOWANCE = 200_000 as Cents;

export interface BankTaxYear {
	/** The Freistellungsauftrag that applies in the year. */
	allowanceCents: Cents;
	/** Year it was entered for; null = none entered so far. */
	allowanceSince: number | null;
	otherIncomeCents: Cents;
}

function resolve(
	rows: readonly (typeof bankTaxYears.$inferSelect)[],
	bankId: string | null,
	year: number
): BankTaxYear {
	const own = rows.filter((row) => row.bankId === bankId);
	const valid = own
		.filter((row) => row.year <= year && row.allowanceCents !== null)
		.sort((a, b) => b.year - a.year)[0];
	return {
		allowanceCents: valid?.allowanceCents ?? ZERO_CENTS,
		allowanceSince: valid?.year ?? null,
		otherIncomeCents: own.find((row) => row.year === year)?.otherIncomeCents ?? ZERO_CENTS
	};
}

export function bankTaxYear(db: Db, bankId: string, year: number): BankTaxYear {
	return resolve(db.select().from(bankTaxYears).all(), bankId, year);
}

/**
 * Saves the details of a bank for a year. The allowance is only stored when it differs from the
 * year before, so a later change of an earlier year still reaches this one.
 */
export function saveBankTaxYear(
	db: Db,
	bankId: string,
	year: number,
	input: { allowanceCents: Cents; otherIncomeCents: Cents }
): void {
	if (!db.select({ id: banks.id }).from(banks).where(eq(banks.id, bankId)).get())
		throw new Error(`Unknown bank ${bankId}`);
	const before = bankTaxYear(db, bankId, year - 1).allowanceCents;
	const values = {
		allowanceCents: input.allowanceCents === before ? null : input.allowanceCents,
		otherIncomeCents: input.otherIncomeCents,
		updatedAt: new Date().toISOString()
	};
	db.insert(bankTaxYears)
		.values({ id: uuidv7(), bankId, year, ...values, createdAt: values.updatedAt })
		.onConflictDoUpdate({ target: [bankTaxYears.bankId, bankTaxYears.year], set: values })
		.run();
}

export function saveTaxBasics(
	db: Db,
	input: { churchRate: ChurchRate; baseRate?: { year: number; rateBp: number | null } }
): void {
	db.transaction(() => {
		setSetting(db, 'tax_church_rate', input.churchRate);
		if (!input.baseRate) return;
		const rates = { ...getSetting(db, 'tax_base_rates') };
		if (input.baseRate.rateBp === null) delete rates[input.baseRate.year];
		else rates[input.baseRate.year] = input.baseRate.rateBp;
		setSetting(db, 'tax_base_rates', rates);
	});
}

/** Reads everything once; the estimate then works without further queries. */
export function readTaxSettings(db: Db): TaxSettings {
	const rows = db.select().from(bankTaxYears).all();
	const chosen = new Map(
		db
			.select({ id: securities.id, taxClass: securities.taxClass })
			.from(securities)
			.where(isNull(securities.deletedAt))
			.all()
			.map((row) => [row.id, row.taxClass])
	);
	return {
		churchRate: getSetting(db, 'tax_church_rate'),
		ownBaseRates: Object.fromEntries(
			Object.entries(getSetting(db, 'tax_base_rates')).map(([year, rate]) => [Number(year), rate])
		),
		allowance: (bankId, year) => resolve(rows, bankId, year).allowanceCents,
		otherIncome: (bankId, year) => resolve(rows, bankId, year).otherIncomeCents,
		taxClass: (securityId) => chosen.get(securityId) ?? null
	};
}
