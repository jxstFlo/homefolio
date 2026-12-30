/**
 * Tax estimate from the bookings of the app: what each bank has seen this year, what is left of
 * the Freistellungsauftrag, and the Vorabpauschale that is due next. Only reads – nothing is
 * booked. The rules live in src/lib/domain/tax*.ts.
 */
import { and, asc, desc, eq, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import {
	accounts,
	categories,
	fxRates,
	securities,
	trades,
	transactions,
	transactionSplits
} from '#lib/db/schema.ts';
import { ASSET_CLASSES } from '#lib/domain/geo.ts';
import { PPM } from '#lib/domain/look-through.ts';
import { priceAfterSplits, type Split } from '#lib/domain/split-prices.ts';
import { priceInEur, splitsFirst } from '#lib/domain/portfolio.ts';
import {
	e10ToCents,
	splitByHoldingPeriod,
	taxHistory,
	type Lot,
	type PrivateSale,
	type TaxHistory,
	type YearAdvance,
	type YearPrices
} from '#lib/domain/tax-lots.ts';
import {
	advanceInflowDate,
	baseRate,
	isFund,
	type BaseRate,
	type ChurchRate,
	type TaxClass
} from '#lib/domain/tax-rules.ts';
import {
	additionalTax,
	afterExemption,
	assess,
	NO_LOSSES,
	type Assessment,
	type LossPots,
	type TaxContext
} from '#lib/domain/tax.ts';
import {
	allocateCents,
	cents,
	ZERO_CENTS,
	type Cents,
	type Price,
	type Quantity
} from '#lib/money/index.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { cashBalances, listBanks } from './accounts.ts';
import { interestCategory } from './categories.ts';
import { securityComposition } from './fund-data.ts';
import { INTEREST_PAYEE, isInterestPayout } from './interest.ts';
import { latestEurPrice, splitsOf, tradedPrices, type Security } from './portfolio.ts';

/** What the user tells the app; everything else follows from the bookings. */
export interface TaxSettings {
	churchRate: ChurchRate;
	/** Base rates entered by hand before an update of the app brings them. */
	ownBaseRates: Readonly<Record<number, number>>;
	/** Freistellungsauftrag of a bank in a year (null = accounts without a bank). */
	allowance: (bankId: string | null, year: number) => Cents;
	/** Taxable income of a bank that is not in the app (e.g. before the app was used). */
	otherIncome: (bankId: string | null, year: number) => Cents;
	/** Tax class chosen by the user; null = suggestion. */
	taxClass: (securityId: string) => TaxClass | null;
}

// --- Tax class ---------------------------------------------------------------------------

export interface TaxClassSuggestion {
	taxClass: TaxClass;
	/** false: only a guess from the kind of security – the user should check it. */
	sure: boolean;
}

/**
 * Suggests how a security is taxed. Funds: more than 50 % shares = Aktienfonds, at least 25 % =
 * Mischfonds (§ 2 Abs. 6 and 7 InvStG); what counts in the end is the fund's prospectus.
 */
export function suggestTaxClass(db: Db, security: Security): TaxClassSuggestion {
	const name = security.name;
	switch (security.kind) {
		case 'stock':
			return { taxClass: 'share', sure: true };
		case 'bond':
			return { taxClass: 'standard', sure: true };
		case 'crypto':
			return { taxClass: 'private_sale', sure: true };
		case 'commodity':
			// only products with a right to delivery are taxed like gold itself
			return /xetra.?gold|euwax\s*gold/i.test(name)
				? { taxClass: 'private_sale', sure: true }
				: { taxClass: 'standard', sure: false };
		case 'other':
			return { taxClass: 'standard', sure: false };
	}
	if (security.kind === 'fund' && /immobili|grundbesitz|hausinvest|wohnen|real estate/i.test(name))
		return { taxClass: 'real_estate_fund', sure: false };
	const classes = securityComposition(db, security).dimensions.asset_class?.weights;
	if (classes && classes.size > 0) {
		const shares = classes.get(ASSET_CLASSES.equity) ?? 0;
		return {
			taxClass: shares * 2 > PPM ? 'equity_fund' : shares * 4 >= PPM ? 'mixed_fund' : 'other_fund',
			sure: true
		};
	}
	if (/bond|anleihe|treasur|gilt|\bgov|geldmarkt|money market|overnight|€str|estr/i.test(name))
		return { taxClass: 'other_fund', sure: false };
	if (/misch|balanced|multi.?asset/i.test(name)) return { taxClass: 'mixed_fund', sure: false };
	return { taxClass: 'equity_fund', sure: false };
}

// --- Prices ------------------------------------------------------------------------------

export interface DatedYearPrices extends YearPrices {
	startDate: string | null;
	endDate: string | null;
	baseRate: BaseRate;
}

/**
 * First and last price of every year in EUR. Around New Year a few days may be missing, so the
 * first price counts until 10 January and otherwise the last one of the old year. A later price
 * (often just the first purchase) would give a wrong result, so it is not used.
 */
function yearPrices(
	db: Db,
	security: Security,
	settings: TaxSettings,
	today: string
): (year: number) => DatedYearPrices {
	// as paid on their day, like the units held then – also when the source has converted them
	const list = tradedPrices(db, security.id).filter((price) => price.date <= today);
	const rates =
		security.currency === 'EUR'
			? []
			: db
					.select()
					.from(fxRates)
					.where(eq(fxRates.currency, security.currency))
					.orderBy(desc(fxRates.date))
					.all();
	const visible = splitsOf(db, security.id).filter((split) => pricesJump(list, split));
	/** In EUR, for the units held on `until`: every split after the price divides it. */
	const inEur = (
		price: { date: string; close: Price } | undefined,
		until: string
	): Price | null => {
		if (!price) return null;
		const close = priceAfterSplits(price, visible, until);
		if (security.currency === 'EUR') return close;
		const rate = rates.find((r) => r.date <= price.date);
		return rate ? priceInEur(close, rate.rateE6) : null;
	};
	return (year) => {
		const first =
			list.find((p) => p.date >= `${year}-01-01` && p.date <= `${year}-01-10`) ??
			list.findLast((p) => p.date >= `${year - 1}-12-20` && p.date < `${year}-01-01`);
		const last = list.findLast((p) => p.date >= `${year}-01-01` && p.date <= `${year}-12-31`);
		const end = today < `${year}-12-31` ? today : `${year}-12-31`;
		const rate = baseRate(year, settings.ownBaseRates);
		return {
			startPrice: inEur(first, end),
			endPrice: inEur(last, end),
			startDate: first?.date ?? null,
			endDate: last?.date ?? null,
			rateBp: rate.rateBp,
			// both prices are for the units at the end of the year
			splitAdjusted: true,
			baseRate: rate
		};
	};
}

/**
 * Prices converted by the source after a split are already turned back, except for small ratios
 * (`split-prices.ts`). Whether the prices jump by the split ratio on that day tells which it is.
 */
function pricesJump(list: readonly { date: string; close: Price }[], split: Split): boolean {
	const before = list.findLast((p) => p.date < split.date);
	const after = list.find((p) => p.date >= split.date);
	if (!before || !after || after.close === 0n) return true;
	const jump = Math.log(Number(before.close) / Number(after.close));
	const expected = Math.log(split.next / split.previous);
	return Math.abs(jump - expected) < Math.abs(jump);
}

// --- Everything the estimate needs ---------------------------------------------------------

export interface SecurityTax {
	security: Security;
	taxClass: TaxClass;
	/** false: suggested by the app and not certain. */
	taxClassSure: boolean;
	history: TaxHistory;
	pricesOf: (year: number) => DatedYearPrices;
}

/** Income of one bank in one year; dividends, sales and Vorabpauschale after Teilfreistellung. */
export interface BankYearIncome {
	interestCents: Cents;
	dividendsCents: Cents;
	/** Dividends before Teilfreistellung. */
	dividendsGrossCents: Cents;
	salesCents: Cents;
	shareSalesCents: Cents;
	/** Gains and losses from sales before Teilfreistellung (shares included). */
	salesGrossCents: Cents;
	/** Vorabpauschale for the year before, which counts as received in this year. */
	advanceCents: Cents;
	otherCents: Cents;
}

export interface TaxData {
	today: string;
	settings: TaxSettings;
	securities: SecurityTax[];
	accounts: Map<string, { id: string; name: string; bankId: string | null }>;
	banks: { id: string | null; name: string }[];
	income: (bankId: string | null, year: number) => BankYearIncome;
	/** Only what arrived up to the day the Vorabpauschale is collected, without that itself. */
	incomeBeforeAdvance: (bankId: string | null, year: number) => BankYearIncome;
	firstYear: number;
}

const yearOf = (date: string) => Number(date.slice(0, 4));

export function loadTaxData(db: Db, settings: TaxSettings, today: string): TaxData {
	const accountRows = db
		.select({ id: accounts.id, name: accounts.name, bankId: accounts.bankId })
		.from(accounts)
		.where(isNull(accounts.deletedAt))
		.all();
	const accountById = new Map(accountRows.map((account) => [account.id, account]));
	const income = new Map<string, BankYearIncome>();
	const early = new Map<string, BankYearIncome>();
	let firstYear = yearOf(today);
	/** The rows an income of that day counts in. */
	const entries = (accountId: string, date: string): BankYearIncome[] => {
		const account = accountById.get(accountId);
		if (!account) return [];
		const year = yearOf(date);
		firstYear = Math.min(firstYear, year);
		const rows = [bucket(income, account.bankId, year)];
		if (date <= advanceInflowDate(year - 1)) rows.push(bucket(early, account.bankId, year));
		return rows;
	};
	const bucket = (
		from: Map<string, BankYearIncome>,
		bankId: string | null,
		year: number
	): BankYearIncome => {
		const key = `${bankId ?? ''}|${year}`;
		let row = from.get(key);
		if (!row) {
			row = {
				interestCents: ZERO_CENTS,
				dividendsCents: ZERO_CENTS,
				dividendsGrossCents: ZERO_CENTS,
				salesCents: ZERO_CENTS,
				shareSalesCents: ZERO_CENTS,
				salesGrossCents: ZERO_CENTS,
				advanceCents: ZERO_CENTS,
				otherCents: settings.otherIncome(bankId, year)
			};
			from.set(key, row);
		}
		return row;
	};

	for (const booking of interestBookings(db, today)) {
		for (const row of entries(booking.accountId, booking.date))
			row.interestCents = cents(row.interestCents + booking.amountCents);
	}

	const entered = db
		.select()
		.from(trades)
		.where(and(isNull(trades.deletedAt), isNotNull(trades.securityId), lte(trades.date, today)))
		.orderBy(asc(trades.date), asc(trades.createdAt), asc(trades.id))
		.all();
	const allTrades = splitsFirst(entered);
	const list: SecurityTax[] = [];
	for (const security of db.select().from(securities).all()) {
		const own = allTrades.filter((trade) => trade.securityId === security.id);
		if (own.length === 0) continue;
		const chosen = settings.taxClass(security.id);
		const suggestion = chosen ? { taxClass: chosen, sure: true } : suggestTaxClass(db, security);
		const { taxClass } = suggestion;
		const pricesOf = yearPrices(db, security, settings, today);
		const history = taxHistory(own, taxClass, pricesOf, today);
		list.push({ security, taxClass, taxClassSure: suggestion.sure, history, pricesOf });
		if (taxClass === 'private_sale') continue;

		for (const trade of own) {
			if (trade.type !== 'dividend') continue;
			for (const row of entries(trade.accountId, trade.date)) {
				row.dividendsGrossCents = cents(row.dividendsGrossCents + trade.amountCents);
				row.dividendsCents = cents(
					row.dividendsCents + afterExemption(trade.amountCents, taxClass)
				);
			}
		}
		for (const sale of history.sales) {
			const gain = afterExemption(sale.gainCents, taxClass);
			for (const row of entries(sale.accountId, sale.date)) {
				row.salesGrossCents = cents(row.salesGrossCents + sale.gainCents);
				if (taxClass === 'share') row.shareSalesCents = cents(row.shareSalesCents + gain);
				else row.salesCents = cents(row.salesCents + gain);
			}
		}
		for (const advance of history.advances) {
			if (advanceInflowDate(advance.year) > today) continue;
			for (const [accountId, amount] of advancePerAccount(advance)) {
				const [row] = entries(accountId, advanceInflowDate(advance.year));
				if (row) row.advanceCents = cents(row.advanceCents + afterExemption(amount, taxClass));
			}
		}
	}

	return {
		today,
		settings,
		securities: list,
		accounts: accountById,
		banks: [
			...listBanks(db).map((bank) => ({ id: bank.id, name: bank.name })),
			{ id: null, name: commonTexts.noBank }
		],
		income: (bankId, year) => bucket(income, bankId, year),
		incomeBeforeAdvance: (bankId, year) => bucket(early, bankId, year),
		firstYear
	};
}

/**
 * Income booked in the category for interest (or below it), also as part of a split booking, and
 * every payout the app has calculated itself, whatever its category is. Those are recognized by
 * the payee as well: bookings of a deleted standing order (a salary) look the same otherwise.
 */
function interestBookings(db: Db, today: string) {
	const root = interestCategory(db);
	const inCategory = root
		? or(eq(categories.id, root.id), eq(categories.parentId, root.id))
		: sql`false`;
	const valid = and(isNull(transactions.deletedAt), lte(transactions.date, today));
	const unsplit = sql`not exists (select 1 from ${transactionSplits} where ${transactionSplits.transactionId} = ${transactions.id})`;
	const whole = db
		.select({
			accountId: transactions.accountId,
			date: transactions.date,
			amountCents: transactions.amountCents
		})
		.from(transactions)
		.leftJoin(categories, eq(categories.id, transactions.categoryId))
		.where(
			and(
				valid,
				or(inCategory, and(isInterestPayout, eq(transactions.payee, INTEREST_PAYEE), unsplit))
			)
		)
		.all();
	const parts = db
		.select({
			accountId: transactions.accountId,
			date: transactions.date,
			amountCents: transactionSplits.amountCents
		})
		.from(transactionSplits)
		.innerJoin(transactions, eq(transactions.id, transactionSplits.transactionId))
		.innerJoin(categories, eq(categories.id, transactionSplits.categoryId))
		.where(and(valid, inCategory))
		.all();
	return [...whole, ...parts];
}

function advancePerAccount(advance: YearAdvance): Map<string, Cents> {
	const sums = new Map<string, bigint>();
	for (const lot of advance.lots)
		sums.set(lot.accountId, (sums.get(lot.accountId) ?? 0n) + lot.amountE10);
	return new Map([...sums].map(([accountId, sum]) => [accountId, e10ToCents(sum)]));
}

// --- One bank, one year ----------------------------------------------------------------------

function taxableIncome(row: BankYearIncome) {
	return {
		generalCents: cents(
			row.interestCents + row.dividendsCents + row.salesCents + row.advanceCents + row.otherCents
		),
		sharesCents: row.shareSalesCents
	};
}

/** Losses a bank carries into a year, from all earlier years in the app. */
function lossesBefore(data: TaxData, bankId: string | null, year: number): LossPots {
	let losses = NO_LOSSES;
	for (let y = data.firstYear; y < year; y++) losses = assessYear(data, bankId, y, losses).losses;
	return losses;
}

function assessYear(
	data: TaxData,
	bankId: string | null,
	year: number,
	losses: LossPots
): Assessment {
	return assess(
		taxableIncome(data.income(bankId, year)),
		losses,
		data.settings.allowance(bankId, year),
		data.settings.churchRate
	);
}

/** The situation of a bank in a year so far – the starting point for the sale calculator. */
export function taxContext(data: TaxData, bankId: string | null, year: number): TaxContext {
	return {
		income: taxableIncome(data.income(bankId, year)),
		losses: lossesBefore(data, bankId, year),
		allowanceCents: data.settings.allowance(bankId, year),
		churchRate: data.settings.churchRate
	};
}

/** The tax of a year split by where it comes from. */
export interface TaxBySource {
	interestCents: Cents;
	dividendsCents: Cents;
	salesCents: Cents;
	advanceCents: Cents;
	otherCents: Cents;
}

export interface BankYear {
	bankId: string | null;
	bankName: string;
	allowanceCents: Cents;
	income: BankYearIncome;
	assessment: Assessment;
	taxBySource: TaxBySource;
}

/**
 * The tax is due on the sum of all income, so no source has a tax of its own. For "Zinsen nach
 * Steuer" it is shared out in proportion to the taxable income of each source.
 */
function taxBySource(row: BankYearIncome, tax: Cents): TaxBySource {
	const weights = [
		row.interestCents,
		row.dividendsCents,
		Math.max(row.salesCents, 0) + Math.max(row.shareSalesCents, 0),
		row.advanceCents,
		row.otherCents
	].map((value) => Math.max(value, 0));
	const [interest, dividends, sales, advance, other] =
		tax > 0 ? allocateCents(tax, weights) : weights.map(() => ZERO_CENTS);
	return {
		interestCents: interest,
		dividendsCents: dividends,
		salesCents: sales,
		advanceCents: advance,
		otherCents: other
	};
}

/** Sales outside the flat tax (crypto, gold with delivery) in one year, split by holding period. */
export function privateSalesOf(data: TaxData, year: number): PrivateSale | null {
	const sales = data.securities
		.filter((item) => item.taxClass === 'private_sale')
		.flatMap((item) => item.history.sales)
		.filter((sale) => yearOf(sale.date) === year && data.accounts.has(sale.accountId))
		.map(splitByHoldingPeriod);
	if (sales.length === 0) return null;
	return {
		taxFreeCents: cents(sales.reduce((sum, sale) => sum + sale.taxFreeCents, 0)),
		withinYearCents: cents(sales.reduce((sum, sale) => sum + sale.withinYearCents, 0))
	};
}

/** Banks with income, losses or a Freistellungsauftrag in a year. */
export function bankYears(data: TaxData, year: number): BankYear[] {
	return data.banks
		.map((bank) => {
			const income = data.income(bank.id, year);
			const assessment = assessYear(data, bank.id, year, lossesBefore(data, bank.id, year));
			return {
				bankId: bank.id,
				bankName: bank.name,
				allowanceCents: data.settings.allowance(bank.id, year),
				income,
				assessment,
				taxBySource: taxBySource(income, assessment.tax.totalCents)
			};
		})
		.filter(
			(row) =>
				row.allowanceCents > 0 ||
				Object.values(row.income).some((value) => value !== 0) ||
				row.assessment.losses.generalCents > 0 ||
				row.assessment.losses.sharesCents > 0
		);
}

// --- Vorabpauschale --------------------------------------------------------------------------

export interface AdvancePosition {
	accountId: string;
	securityId: string;
	name: string;
	taxClass: TaxClass;
	taxClassSure: boolean;
	quantity: Quantity;
	/** Vorabpauschale before Teilfreistellung; null when a price is missing. */
	amountCents: Cents | null;
	taxableCents: Cents;
	startPrice: Price | null;
	startDate: string | null;
	endPrice: Price | null;
	endDate: string | null;
	distributionsPerUnitCents: Cents;
}

export interface AdvanceDepot {
	accountId: string;
	accountName: string;
	bankId: string | null;
	bankName: string;
	positions: AdvancePosition[];
	amountCents: Cents;
	taxableCents: Cents;
	allowanceUsedCents: Cents;
	/** Freistellungsauftrag of the bank in the year of the payment. */
	allowanceCents: Cents;
	/** Tax the bank will probably collect – this much money should be on the account. */
	taxCents: Cents;
	/** Account the last purchases of this depot were paid from. */
	settlement: { id: string; name: string; balanceCents: Cents } | null;
}

export interface AdvancePreview {
	year: number;
	dueDate: string;
	baseRate: BaseRate;
	/** The year is still running, so prices and units can change. */
	running: boolean;
	depots: AdvanceDepot[];
	amountCents: Cents;
	taxableCents: Cents;
	taxCents: Cents;
	missing: AdvancePosition[];
}

/**
 * The year whose Vorabpauschale matters now: in January still the past year (it is being
 * collected), afterwards the running one.
 */
export function advanceYear(today: string): number {
	return today.slice(5, 7) === '01' ? yearOf(today) - 1 : yearOf(today);
}

export function advancePreview(db: Db, data: TaxData, year: number): AdvancePreview {
	const byDepot = new Map<string, AdvancePosition[]>();
	for (const item of data.securities) {
		if (!isFund(item.taxClass)) continue;
		const advance = item.history.advances.find((a) => a.year === year);
		if (!advance) continue;
		const known = item.pricesOf(year);
		for (const [accountId, amount] of advancePerAccount(advance)) {
			if (!data.accounts.has(accountId)) continue;
			const lots = advance.lots.filter((lot) => lot.accountId === accountId);
			const missing = advance.perUnitE10 === null;
			const position: AdvancePosition = {
				accountId,
				securityId: item.security.id,
				name: item.security.name,
				taxClass: item.taxClass,
				taxClassSure: item.taxClassSure,
				quantity: lots.reduce((sum, lot) => sum + lot.quantity, 0n) as Quantity,
				amountCents: missing ? null : amount,
				taxableCents: missing ? ZERO_CENTS : afterExemption(amount, item.taxClass),
				startPrice: known.startPrice,
				startDate: known.startDate,
				endPrice: known.endPrice,
				endDate: known.endDate,
				distributionsPerUnitCents: e10ToCents(advance.distributionsPerUnitE10)
			};
			byDepot.set(accountId, [...(byDepot.get(accountId) ?? []), position]);
		}
	}

	const balances = cashBalances(db, data.today);
	const depots: AdvanceDepot[] = [...byDepot].map(([accountId, positions]) => {
		const account = data.accounts.get(accountId);
		return {
			accountId,
			accountName: account?.name ?? '?',
			bankId: account?.bankId ?? null,
			bankName: data.banks.find((b) => b.id === (account?.bankId ?? null))?.name ?? '?',
			positions: positions.sort((a, b) => b.taxableCents - a.taxableCents),
			amountCents: cents(positions.reduce((sum, p) => sum + (p.amountCents ?? 0), 0)),
			taxableCents: cents(positions.reduce((sum, p) => sum + p.taxableCents, 0)),
			allowanceUsedCents: ZERO_CENTS,
			allowanceCents: data.settings.allowance(account?.bankId ?? null, year + 1),
			taxCents: ZERO_CENTS,
			settlement: settlementAccount(db, data, accountId, balances)
		};
	});

	// It arrives on the first working day: only what came in up to then (interest of December,
	// booked on 1 January) has already used some of the allowance of the new year.
	for (const bankId of new Set(depots.map((depot) => depot.bankId))) {
		const own = depots.filter((depot) => depot.bankId === bankId && depot.taxableCents > 0);
		if (own.length === 0) continue;
		const total = cents(own.reduce((sum, depot) => sum + depot.taxableCents, 0));
		const result = additionalTax(
			{
				income: taxableIncome(data.incomeBeforeAdvance(bankId, year + 1)),
				losses: lossesBefore(data, bankId, year + 1),
				allowanceCents: data.settings.allowance(bankId, year + 1),
				churchRate: data.settings.churchRate
			},
			{ generalCents: total, sharesCents: ZERO_CENTS }
		);
		const weights = own.map((depot) => depot.taxableCents);
		const taxes = allocateCents(result.taxCents, weights);
		const used = allocateCents(result.allowanceUsedCents, weights);
		own.forEach((depot, i) => {
			depot.taxCents = taxes[i];
			depot.allowanceUsedCents = used[i];
		});
	}

	const sum = (pick: (depot: AdvanceDepot) => number) =>
		cents(depots.reduce((total, depot) => total + pick(depot), 0));
	return {
		year,
		dueDate: advanceInflowDate(year),
		baseRate: baseRate(year, data.settings.ownBaseRates),
		running: yearOf(data.today) === year,
		depots: depots.sort((a, b) => b.taxCents - a.taxCents || b.amountCents - a.amountCents),
		amountCents: sum((d) => d.amountCents),
		taxableCents: sum((d) => d.taxableCents),
		taxCents: sum((d) => d.taxCents),
		missing: depots.flatMap((d) => d.positions).filter((p) => p.amountCents === null)
	};
}

/** The account the depot was last paid from; otherwise the depot itself if it holds money. */
function settlementAccount(
	db: Db,
	data: TaxData,
	depotId: string,
	balances: Map<string, Cents>
): AdvanceDepot['settlement'] {
	const last = db
		.select({ accountId: transactions.accountId })
		.from(trades)
		.innerJoin(transactions, eq(transactions.id, trades.cashTransactionId))
		.where(
			and(eq(trades.accountId, depotId), isNull(trades.deletedAt), isNull(transactions.deletedAt))
		)
		.orderBy(desc(trades.date), desc(trades.createdAt))
		.limit(1)
		.get();
	const own = (balances.get(depotId) ?? 0) !== 0 ? depotId : undefined;
	const account = data.accounts.get(last?.accountId ?? own ?? '');
	if (!account) return null;
	return {
		id: account.id,
		name: account.name,
		balanceCents: balances.get(account.id) ?? ZERO_CENTS
	};
}

// --- Verkaufsrechner ---------------------------------------------------------------------------

export interface SellablePosition {
	accountId: string;
	accountName: string;
	bankName: string;
	securityId: string;
	name: string;
	taxClass: TaxClass;
	taxClassSure: boolean;
	quantity: Quantity;
	quantityDecimals: number;
	price: Price | null;
	priceDate: string | null;
	lots: Lot[];
	context: TaxContext;
	/** Years for which a Vorabpauschale could not be calculated (price missing). */
	missingYears: number[];
}

/** Everything held, with what the sale calculator needs to work without asking the server. */
export function sellablePositions(db: Db, data: TaxData): SellablePosition[] {
	const year = yearOf(data.today);
	const result: SellablePosition[] = [];
	for (const item of data.securities) {
		const price = latestEurPrice(db, item.security, data.today);
		for (const accountId of new Set(item.history.lots.map((lot) => lot.accountId))) {
			const account = data.accounts.get(accountId);
			const lots = item.history.lots.filter(
				(lot) => lot.accountId === accountId && lot.quantity > 0n
			);
			if (!account || lots.length === 0) continue;
			result.push({
				accountId,
				accountName: account.name,
				bankName: data.banks.find((b) => b.id === account.bankId)?.name ?? '?',
				securityId: item.security.id,
				name: item.security.name,
				taxClass: item.taxClass,
				taxClassSure: item.taxClassSure,
				quantity: lots.reduce((sum, lot) => sum + lot.quantity, 0n) as Quantity,
				quantityDecimals: item.security.quantityDecimals,
				price: price?.price ?? null,
				priceDate: price?.date ?? null,
				lots,
				context: taxContext(data, account.bankId, year),
				missingYears: item.history.advances
					.filter((a) => a.year < year && a.perUnitE10 === null)
					.map((a) => a.year)
			});
		}
	}
	return result.sort((a, b) => a.name.localeCompare(b.name, 'de'));
}
