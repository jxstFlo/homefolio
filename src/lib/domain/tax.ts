import { cents, mulCents, ZERO_CENTS, type Cents } from '../money/index.ts';
import { divRound } from '../money/decimal.ts';
import { exemptPercent, type ChurchRate, type TaxClass } from './tax-rules.ts';

export interface TaxAmounts {
	incomeTaxCents: Cents;
	soliCents: Cents;
	churchCents: Cents;
	totalCents: Cents;
}

export const NO_TAX: TaxAmounts = {
	incomeTaxCents: ZERO_CENTS,
	soliCents: ZERO_CENTS,
	churchCents: ZERO_CENTS,
	totalCents: ZERO_CENTS
};

/**
 * Tax on a taxable amount (after allowance): income tax = e ÷ (4 + k) (§ 32d Abs. 1 EStG,
 * without foreign tax), Soli 5,5 % and church tax k % of it, fractions of a cent dropped.
 * Example: 156,80 € → 39,20 € + 2,15 € Soli = 41,35 €.
 */
export function capitalTax(taxable: Cents, churchRate: ChurchRate): TaxAmounts {
	if (taxable <= 0) return NO_TAX;
	const incomeTax = divRound(BigInt(taxable) * 100n, 400n + BigInt(churchRate));
	const soli = (incomeTax * 55n) / 1000n;
	const church = (incomeTax * BigInt(churchRate)) / 100n;
	return {
		incomeTaxCents: cents(Number(incomeTax)),
		soliCents: cents(Number(soli)),
		churchCents: cents(Number(church)),
		totalCents: cents(Number(incomeTax + soli + church))
	};
}

/** What is left of fund income (or a fund loss) after the Teilfreistellung. */
export function afterExemption(amount: Cents, taxClass: TaxClass): Cents {
	return mulCents(amount, 100 - exemptPercent(taxClass), 100);
}

/** Taxable income of one bank in one year, after the Teilfreistellung; losses are negative. */
export interface BankIncome {
	/** Interest, dividends, Vorabpauschale, gains and losses except from selling shares. */
	generalCents: Cents;
	/** Gains and losses from selling shares – losses only offset gains from shares. */
	sharesCents: Cents;
}

/** Losses not used yet (Verlusttöpfe), as positive amounts. */
export interface LossPots {
	generalCents: Cents;
	sharesCents: Cents;
}

export const NO_LOSSES: LossPots = { generalCents: ZERO_CENTS, sharesCents: ZERO_CENTS };

export interface Assessment {
	/** Income left after offsetting losses, before the allowance. */
	incomeCents: Cents;
	allowanceUsedCents: Cents;
	allowanceLeftCents: Cents;
	taxableCents: Cents;
	tax: TaxAmounts;
	/** Losses carried into the next year. */
	losses: LossPots;
}

/**
 * One bank, one year: first losses are offset, then the Freistellungsauftrag is used, the rest
 * is taxed. The order of the bookings within the year does not matter – a later loss gives
 * back tax paid earlier.
 */
export function assess(
	income: BankIncome,
	previousLosses: LossPots,
	allowance: Cents,
	churchRate: ChurchRate
): Assessment {
	const shares = income.sharesCents - previousLosses.sharesCents;
	const total = income.generalCents - previousLosses.generalCents + Math.max(shares, 0);
	const left = cents(Math.max(total, 0));
	const used = cents(Math.min(left, allowance));
	const taxable = cents(left - used);
	return {
		incomeCents: left,
		allowanceUsedCents: used,
		allowanceLeftCents: cents(allowance - used),
		taxableCents: taxable,
		tax: capitalTax(taxable, churchRate),
		losses: {
			generalCents: cents(Math.max(-total, 0)),
			sharesCents: cents(Math.max(-shares, 0))
		}
	};
}

/** A bank's situation in one year, before an additional income is looked at. */
export interface TaxContext {
	income: BankIncome;
	losses: LossPots;
	allowanceCents: Cents;
	churchRate: ChurchRate;
}

export interface AdditionalTax {
	before: Assessment;
	after: Assessment;
	/** Allowance that this income uses up. */
	allowanceUsedCents: Cents;
	/** Additional tax; negative when a loss gives back tax already paid this year. */
	taxCents: Cents;
}

/** Tax caused by one more income (a sale, the Vorabpauschale) on top of the year so far. */
export function additionalTax(context: TaxContext, extra: BankIncome): AdditionalTax {
	const run = (income: BankIncome) =>
		assess(income, context.losses, context.allowanceCents, context.churchRate);
	const before = run(context.income);
	const after = run({
		generalCents: cents(context.income.generalCents + extra.generalCents),
		sharesCents: cents(context.income.sharesCents + extra.sharesCents)
	});
	return {
		before,
		after,
		allowanceUsedCents: cents(after.allowanceUsedCents - before.allowanceUsedCents),
		taxCents: cents(after.tax.totalCents - before.tax.totalCents)
	};
}
