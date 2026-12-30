import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recurringJob } from '../../../src/jobs/recurring-run.ts';
import { accounts, transactions } from '../../../src/lib/db/schema.ts';
import { cents } from '../../../src/lib/money/index.ts';
import {
	configureAutomation,
	runAccountAutomation
} from '../../../src/lib/server/services/account-automation.ts';
import {
	cashBalances,
	createAccount,
	getAccount,
	setAccountArchived
} from '../../../src/lib/server/services/accounts.ts';
import {
	deleteRate,
	endingSoon,
	interestOutlook,
	listRates,
	maturityOutlook,
	saveRate,
	setMaturityDate,
	type RateInput
} from '../../../src/lib/server/services/interest.ts';
import {
	interestNotifications,
	runNotifications,
	savePushSubscription
} from '../../../src/lib/server/services/notifications.ts';
import {
	createTransaction,
	deleteTransaction,
	listTransactions,
	updateTransaction
} from '../../../src/lib/server/services/transactions.ts';
import { createHousehold } from '../../fixtures/data.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

// Tagesgeld of the test household: 5.000,00 € since 1 January 2026.
// At 3,65 % it earns exactly 0,50 € per day, at 7,30 % 1,00 €.
let test: TestDb;
let h: ReturnType<typeof createHousehold>;
beforeEach(() => {
	test = createTestDb();
	h = createHousehold(test.db);
});
afterEach(() => test.cleanup());

const save = (
	input: Partial<RateInput> & { validFrom: string; rateBp: number },
	today: string,
	accountId = h.savings
) => saveRate(test.db, accountId, { validUntil: null, ...input }, today);
const run = (today: string) => runAccountAutomation(test.db, today).interestPayouts;
/** Interest bookings, oldest first: [date, cents]. */
const payouts = (accountId = h.savings) =>
	listTransactions(test.db, { type: 'income', accountId })
		.rows.map((row) => [row.date, row.amountCents])
		.reverse();
const festgeld = (openingDate: string) =>
	createAccount(test.db, {
		name: 'Festgeld',
		bankId: h.bank,
		type: 'fixed_deposit',
		openingBalanceCents: cents(1_000_000),
		openingDate,
		includeInNetWorth: true
	});

describe('monthly interest (Tagesgeld)', () => {
	it('is booked as income in "Zinsen" on the 1st of the next month, never twice', () => {
		save({ validFrom: '2026-11-01', rateBp: 365 }, '2026-11-01');
		expect(run('2026-11-30')).toBe(0);
		expect(runAccountAutomation(test.db, '2026-12-01')).toMatchObject({
			interestPayouts: 1,
			errors: []
		});
		// 30 × 0,50 €
		expect(listTransactions(test.db).rows[0]).toMatchObject({
			date: '2026-12-01',
			amountCents: 1_500,
			type: 'income',
			categoryName: 'Zinsen',
			accountName: 'Tagesgeld',
			note: null
		});
		expect(cashBalances(test.db).get(h.savings)).toBe(501_500);
		expect(run('2026-12-15')).toBe(0);
	});

	it('pays both rates in one booking when the bank changes the rate on the 15th', () => {
		save({ validFrom: '2026-12-01', rateBp: 365 }, '2026-12-01');
		save({ validFrom: '2026-12-15', rateBp: 730 }, '2026-12-16');
		expect(run('2027-01-01')).toBe(1);
		// 14 × 0,50 € + 17 × 1,00 € = 24,00 €
		expect(listTransactions(test.db).rows[0]).toMatchObject({
			date: '2027-01-01',
			amountCents: 2_400,
			note: expect.stringMatching(/^3,65\s% bis 14\.12\.2026, dann 7,30\s%$/)
		});
	});

	it('pays interest on interest and follows deposits', () => {
		save({ validFrom: '2026-11-01', rateBp: 365 }, '2026-11-01');
		run('2026-12-01');
		createTransaction(test.db, {
			type: 'transfer',
			accountId: h.giro,
			toAccountId: h.savings,
			date: '2026-12-10',
			amountCents: cents(100_000)
		});
		run('2027-01-01');
		// (501500 × 9 + 601500 × 22) × 365 / 3 650 000 = 1774,65 cents → 17,75 €
		expect(payouts()).toEqual([
			['2026-12-01', 1_500],
			['2027-01-01', 1_775]
		]);
	});

	it('counts from the day the first rate applies and catches up missed months', () => {
		save({ validFrom: '2026-11-16', rateBp: 365 }, '2026-11-20');
		// 16–30 November: 15 × 0,50 €
		expect(run('2027-02-03')).toBe(3);
		expect(payouts()[0]).toEqual(['2026-12-01', 750]);
		expect(payouts().map(([date]) => date)).toEqual(['2026-12-01', '2027-01-01', '2027-02-01']);
	});

	it('the first rate never books months before the current one', () => {
		save({ validFrom: '2026-01-01', rateBp: 365 }, '2026-11-20');
		run('2026-12-01');
		expect(payouts()).toEqual([['2026-12-01', 1_500]]);
	});

	it('an earlier start within the running month still counts', () => {
		const first = save({ validFrom: '2026-11-20', rateBp: 365 }, '2026-11-20');
		if (!first.ok) throw new Error('not saved');
		save({ id: first.id, validFrom: '2026-11-11', rateBp: 365 }, '2026-11-21');
		run('2026-12-01');
		expect(payouts()).toEqual([['2026-12-01', 1_000]]); // 20 × 0,50 €
		expect(listRates(test.db, h.savings)).toHaveLength(1);
	});

	it('stops with 0 %, with the last rate deleted and on other account types', () => {
		save({ validFrom: '2026-11-01', rateBp: 365 }, '2026-11-01');
		save({ validFrom: '2026-11-11', rateBp: 0 }, '2026-11-11');
		run('2027-02-01');
		expect(payouts()).toEqual([['2026-12-01', 500]]);
		for (const rate of listRates(test.db, h.savings)) deleteRate(test.db, rate.id, '2027-02-01');
		expect(getAccount(test.db, h.savings)?.interestFrom).toBeNull();
		expect(save({ validFrom: '2026-11-01', rateBp: 365 }, '2026-11-01', h.giro)).toMatchObject({
			ok: false
		});
	});

	it('does not pay the same month twice after deleting and entering a rate again', () => {
		save({ validFrom: '2026-11-01', rateBp: 365 }, '2026-11-01');
		run('2026-12-01');
		deleteRate(test.db, listRates(test.db, h.savings)[0].id, '2026-12-05');
		save({ validFrom: '2026-01-01', rateBp: 365 }, '2026-12-05');
		expect(run('2026-12-31')).toBe(0);
		expect(payouts()).toEqual([['2026-12-01', 1_500]]);
	});

	it('runs with the nightly job', () => {
		save({ validFrom: '2026-11-01', rateBp: 365 }, '2026-11-01');
		expect(recurringJob(test.db, '2026-12-01')).toBe(
			'0 gebucht, 0 zur Bestätigung vorgemerkt, 1 Zinszahlungen gebucht'
		);
	});
});

describe('promotional rate (Aktionszins)', () => {
	it('ends on its last day; then the normal rate applies by itself', () => {
		save({ validFrom: '2026-09-01', rateBp: 365 }, '2026-12-01');
		save({ validFrom: '2026-12-01', validUntil: '2027-01-10', rateBp: 730 }, '2026-12-01');
		run('2027-02-01');
		// December 31 × 1,00 € = 31,00 €
		// January on 5.031,00 €: 10 × 1,0062 € + 21 × 0,5031 € = 20,6271 € → 20,63 €
		expect(payouts()).toEqual([
			['2027-01-01', 3_100],
			['2027-02-01', 2_063]
		]);
	});

	it('needs the normal rate that follows and stores it along', () => {
		const input = { validFrom: '2026-12-01', validUntil: '2027-01-10', rateBp: 730 };
		expect(save(input, '2026-12-01')).toMatchObject({
			ok: false,
			errors: { nextRate: expect.any(String) }
		});
		expect(listRates(test.db, h.savings)).toEqual([]);
		expect(save({ ...input, nextRateBp: 100 }, '2026-12-01')).toMatchObject({ ok: true });
		expect(listRates(test.db, h.savings).map((r) => [r.validFrom, r.validUntil, r.rateBp])).toEqual(
			[
				['2026-12-01', '2027-01-10', 730],
				['2026-12-01', null, 100]
			]
		);
	});

	it('is announced before it ends, once', async () => {
		save({ validFrom: '2026-09-01', rateBp: 125 }, '2026-12-01');
		save({ validFrom: '2026-12-01', validUntil: '2027-01-31', rateBp: 300 }, '2026-12-01');
		expect(endingSoon(test.db, '2027-01-16', 14)).toEqual([]);
		expect(endingSoon(test.db, '2027-01-17', 14)).toEqual([
			expect.objectContaining({
				kind: 'promo',
				accountId: h.savings,
				accountName: 'Tagesgeld',
				date: '2027-01-31',
				rateBp: 300,
				nextRateBp: 125
			})
		]);
		expect(endingSoon(test.db, '2027-01-31', 14)).toHaveLength(1);
		expect(endingSoon(test.db, '2027-02-01', 14)).toEqual([]);

		expect(interestNotifications(test.db, '2027-01-17')).toEqual([
			expect.objectContaining({
				kind: 'interest',
				title: 'Aktionszins endet am 31.01.2027',
				body: expect.stringMatching(/^Tagesgeld: 3,00\s% bis 31\.01\.2027, danach 1,25\s%\.$/),
				url: `/konten/${h.savings}/zinsen`
			})
		]);
		savePushSubscription(
			test.db,
			{
				endpoint: 'https://push.example/device',
				p256dh:
					'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
				auth: 'BTBZMqHH6r4Tts7J_aSIgg'
			},
			'iPhone'
		);
		let sent = 0;
		const notify = (today: string) =>
			runNotifications(test.db, today, {
				origin: 'https://finanzen.example',
				fetchImpl: async () => {
					sent++;
					return { status: 201 };
				}
			});
		await notify('2027-01-17');
		await notify('2027-01-18');
		expect(sent).toBe(1);
	});

	it('is not announced when the rate does not get worse or the account is archived', () => {
		save({ validFrom: '2026-09-01', rateBp: 300 }, '2026-12-01');
		save({ validFrom: '2026-12-01', validUntil: '2027-01-31', rateBp: 300 }, '2026-12-01');
		expect(endingSoon(test.db, '2027-01-20', 14)).toEqual([]);
		save({ validFrom: '2027-01-15', rateBp: 100 }, '2026-12-01');
		expect(endingSoon(test.db, '2027-01-20', 14)).toHaveLength(1);
		setAccountArchived(test.db, h.savings, true);
		expect(endingSoon(test.db, '2027-01-20', 14)).toEqual([]);
	});
});

describe('a rate entered for a time that is already paid', () => {
	/** 3,65 % since 1 November; November (15,00 €) and December are paid. */
	function twoMonthsPaid() {
		save({ validFrom: '2026-11-01', rateBp: 365 }, '2026-11-01');
		run('2027-01-01');
		// December on 5.015,00 €: 31 × 0,5015 € = 15,5465 € → 15,55 €
		expect(payouts()).toEqual([
			['2026-12-01', 1_500],
			['2027-01-01', 1_555]
		]);
	}
	const late = { validFrom: '2026-11-21', rateBp: 730 };

	it('asks first and changes nothing', () => {
		twoMonthsPaid();
		const result = save(late, '2027-01-05');
		// November: 20 × 0,50 € + 10 × 1,00 € = 20,00 €
		// December on 5.020,00 € at 7,30 %: 31 × 1,004 € = 31,124 € → 31,12 €
		expect(result).toMatchObject({
			ok: false,
			paid: {
				bookings: [
					{ date: '2026-12-01', bookedCents: 1_500, newCents: 2_000 },
					{ date: '2027-01-01', bookedCents: 1_555, newCents: 3_112 }
				]
			}
		});
		expect(payouts().map(([, amount]) => amount)).toEqual([1_500, 1_555]);
		expect(listRates(test.db, h.savings)).toHaveLength(1);
	});

	it('keeps the bookings when told so; only the future uses the new rate', () => {
		twoMonthsPaid();
		expect(save({ ...late, paid: { choice: 'keep', key: '' } }, '2027-01-05')).toMatchObject({
			ok: true,
			changedBookings: 0
		});
		run('2027-02-01');
		// January on 5.030,55 € at 7,30 %: 31 × 1,00611 € = 31,18941 € → 31,19 €
		expect(payouts()).toEqual([
			['2026-12-01', 1_500],
			['2027-01-01', 1_555],
			['2027-02-01', 3_119]
		]);
	});

	it('corrects the bookings when told so', () => {
		twoMonthsPaid();
		const asked = save(late, '2027-01-05');
		if (asked.ok || !asked.paid) throw new Error('should ask');
		expect(
			save({ ...late, paid: { choice: 'update', key: asked.paid.key } }, '2027-01-05')
		).toMatchObject({ ok: true, changedBookings: 2 });
		expect(payouts()).toEqual([
			['2026-12-01', 2_000],
			['2027-01-01', 3_112]
		]);
		expect(listTransactions(test.db, { type: 'income' }).rows[1].note).toMatch(
			/^3,65\s% bis 20\.11\.2026, dann 7,30\s%$/
		);
		// saving the same again: nothing left to correct
		const [rate] = listRates(test.db, h.savings);
		expect(save({ ...late, id: rate.id }, '2027-01-05')).toMatchObject({ ok: true });
	});

	it('keeps a note the user wrote', () => {
		twoMonthsPaid();
		const november = listTransactions(test.db, { type: 'income' }).rows[1];
		test.db
			.update(transactions)
			.set({ note: 'laut Kontoauszug' })
			.where(eq(transactions.id, november.id))
			.run();
		const asked = save(late, '2027-01-05');
		if (asked.ok || !asked.paid) throw new Error('should ask');
		save({ ...late, paid: { choice: 'update', key: asked.paid.key } }, '2027-01-05');
		const rows = listTransactions(test.db, { type: 'income' }).rows;
		expect(rows[1]).toMatchObject({ amountCents: 2_000, note: 'laut Kontoauszug' });
	});

	it('asks again when the answer belongs to other numbers', () => {
		twoMonthsPaid();
		const asked = save(late, '2027-01-05');
		if (asked.ok || !asked.paid) throw new Error('should ask');
		expect(
			save(
				{ ...late, rateBp: 1_460, paid: { choice: 'update', key: asked.paid.key } },
				'2027-01-05'
			)
		).toMatchObject({ ok: false });
		expect(payouts().map(([, amount]) => amount)).toEqual([1_500, 1_555]);
	});

	it('only touches periods the change matters for, and none corrected to that value already', () => {
		twoMonthsPaid();
		// typed off the bank statement: 31 × 0,5015 € + 11 × 0,5015 € more from 21 December = 21,06 €
		const december = listTransactions(test.db, { type: 'income' }).rows[0];
		updateTransaction(test.db, december.id, {
			type: 'income',
			accountId: h.savings,
			date: '2027-01-01',
			amountCents: cents(2_106),
			categoryId: h.category('Zinsen'),
			payee: 'Zinsen'
		});
		expect(save({ validFrom: '2026-12-21', rateBp: 730 }, '2027-01-05')).toMatchObject({
			ok: true
		});
		expect(payouts()).toEqual([
			['2026-12-01', 1_500],
			['2027-01-01', 2_106]
		]);
	});

	it('leaves deleted and split bookings alone', () => {
		twoMonthsPaid();
		const [december, november] = listTransactions(test.db, { type: 'income' }).rows;
		deleteTransaction(test.db, november.id);
		updateTransaction(test.db, december.id, {
			type: 'income',
			accountId: h.savings,
			date: '2027-01-01',
			amountCents: cents(1_555),
			splits: [
				{ categoryId: h.category('Zinsen'), amountCents: cents(1_000) },
				{ categoryId: h.category('Erstattungen'), amountCents: cents(555) }
			]
		});
		// nothing to decide: saved without a question, no booking changed or added
		expect(save(late, '2027-01-05')).toMatchObject({ ok: true, changedBookings: 0 });
		expect(payouts()).toEqual([['2027-01-01', 1_555]]);
	});

	it('removes a payout that becomes 0 €', () => {
		twoMonthsPaid();
		const zero = { validFrom: '2026-12-01', rateBp: 0 };
		const asked = save(zero, '2027-01-05');
		if (asked.ok || !asked.paid) throw new Error('should ask');
		save({ ...zero, paid: { choice: 'update', key: asked.paid.key } }, '2027-01-05');
		expect(payouts()).toEqual([['2026-12-01', 1_500]]);
	});

	it('deleting a rate never touches bookings', () => {
		twoMonthsPaid();
		save({ ...late, paid: { choice: 'keep', key: '' } }, '2027-01-05');
		deleteRate(test.db, listRates(test.db, h.savings)[0].id, '2027-01-05');
		expect(payouts().map(([, amount]) => amount)).toEqual([1_500, 1_555]);
	});
});

describe('Festgeld', () => {
	it('pays once a year on the anniversary', () => {
		const deposit = festgeld('2026-03-15');
		save({ validFrom: '2026-03-15', rateBp: 200 }, '2026-03-15', deposit);
		expect(run('2027-03-14')).toBe(0);
		expect(run('2027-03-15')).toBe(1);
		expect(payouts(deposit)).toEqual([['2027-03-15', 20_000]]); // 10.000 € at 2 % for 365 days
	});

	it('pays for the last time on the end date and shows the amount at the end', () => {
		const deposit = festgeld('2026-03-15');
		save({ validFrom: '2026-03-15', rateBp: 200 }, '2026-03-15', deposit);
		setMaturityDate(test.db, deposit, '2027-09-15', '2026-03-15');
		// 200,00 € in March; then 184 days on 10.200 € at 2 %: 1.020.000 × 184 × 200 / 3.650.000
		// = 10283,84 cents → 102,84 € → 10.302,84 € at the end
		expect(maturityOutlook(test.db, getAccount(test.db, deposit)!)).toEqual({
			date: '2027-09-15',
			interestCents: 30_284,
			totalCents: 1_030_284
		});
		expect(run('2028-12-31')).toBe(2);
		expect(payouts(deposit)).toEqual([
			['2027-03-15', 20_000],
			['2027-09-15', 10_284]
		]);
		expect(cashBalances(test.db, '2028-12-31').get(deposit)).toBe(1_030_284);
		// nothing more to come: the amount at the end is what is there
		expect(maturityOutlook(test.db, getAccount(test.db, deposit)!)).toEqual({
			date: '2027-09-15',
			interestCents: 0,
			totalCents: 1_030_284
		});
	});

	it('follows a leap year to the day', () => {
		const deposit = festgeld('2027-07-01');
		save({ validFrom: '2027-07-01', rateBp: 365 }, '2027-07-01', deposit);
		setMaturityDate(test.db, deposit, '2028-07-01', '2027-07-01');
		run('2028-07-01');
		// 184 days in 2027 × 1,00 € + 182 days in 2028 × 365/366 € = 365,5027 € → 365,50 €
		expect(payouts(deposit)).toEqual([['2028-07-01', 36_550]]);
	});

	it('is announced before the term ends', () => {
		const deposit = festgeld('2026-03-15');
		save({ validFrom: '2026-03-15', rateBp: 200 }, '2026-03-15', deposit);
		setMaturityDate(test.db, deposit, '2027-03-15', '2026-03-15');
		expect(endingSoon(test.db, '2027-02-28', 14)).toEqual([]);
		expect(endingSoon(test.db, '2027-03-01', 14)).toEqual([
			expect.objectContaining({
				kind: 'maturity',
				accountName: 'Festgeld',
				date: '2027-03-15',
				totalCents: 1_020_000
			})
		]);
		expect(interestNotifications(test.db, '2027-03-01')).toEqual([
			expect.objectContaining({
				title: 'Festgeld endet am 15.03.2027',
				body: expect.stringMatching(/^Festgeld: am Ende sind es voraussichtlich 10\.200,00\s€\.$/),
				url: `/konten/${deposit}`
			})
		]);
	});

	it('turned into a Tagesgeld long after its end: nothing for the time in between', () => {
		const deposit = festgeld('2026-01-10');
		save({ validFrom: '2026-01-10', rateBp: 365 }, '2026-01-10', deposit);
		setMaturityDate(test.db, deposit, '2027-01-05', '2026-01-10');
		run('2027-06-05');
		// 360 days × 1,00 €
		expect(payouts(deposit)).toEqual([['2027-01-05', 36_000]]);
		test.db.update(accounts).set({ type: 'savings' }).where(eq(accounts.id, deposit)).run();
		const off = { settlementDay: null, settlementAccountId: null };
		configureAutomation(test.db, deposit, off, '2027-06-05');
		run('2027-07-01');
		// only June: 30 days on 10.360 € = 30 × 1,036 € = 31,08 €
		expect(payouts(deposit)).toEqual([
			['2027-01-05', 36_000],
			['2027-07-01', 3_108]
		]);
	});

	it('changing the type never pays a time twice', () => {
		save({ validFrom: '2026-11-01', rateBp: 365 }, '2026-11-01');
		run('2027-01-01');
		test.db.update(accounts).set({ type: 'fixed_deposit' }).where(eq(accounts.id, h.savings)).run();
		const off = { settlementDay: null, settlementAccountId: null };
		configureAutomation(test.db, h.savings, off, '2027-01-05');
		expect(getAccount(test.db, h.savings)?.interestFrom).toBe('2027-01-01');
		// as a checking account it earns nothing; the list of rates stays
		test.db.update(accounts).set({ type: 'checking' }).where(eq(accounts.id, h.savings)).run();
		configureAutomation(test.db, h.savings, off, '2027-01-05');
		expect(getAccount(test.db, h.savings)?.interestFrom).toBeNull();
		expect(listRates(test.db, h.savings)).toHaveLength(1);
	});
});

describe('interestOutlook', () => {
	it('shows the parts of the next payout with the balance as it is now', () => {
		save({ validFrom: '2026-12-01', rateBp: 365 }, '2026-12-01');
		save({ validFrom: '2026-12-15', rateBp: 730 }, '2026-12-16');
		expect(interestOutlook(test.db, getAccount(test.db, h.savings)!)).toMatchObject({
			dueDate: '2027-01-01',
			totalCents: 2_400,
			segments: [
				{ from: '2026-12-01', to: '2026-12-14', cents: 700 },
				{ from: '2026-12-15', to: '2026-12-31', cents: 1_700 }
			]
		});
		expect(interestOutlook(test.db, getAccount(test.db, h.giro)!)).toBeNull();
	});

	it('equals what is booked later', () => {
		save({ validFrom: '2026-12-01', rateBp: 217 }, '2026-12-01');
		save({ validFrom: '2026-12-09', rateBp: 183 }, '2026-12-16');
		const outlook = interestOutlook(test.db, getAccount(test.db, h.savings)!)!;
		run('2027-01-01');
		const booking = test.db.select().from(transactions).all()[0];
		expect(booking.amountCents).toBe(outlook.totalCents);
	});
});
