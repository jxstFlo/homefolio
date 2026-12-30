import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cents, fromMicro, priceE4 } from '../../../src/lib/money/index.ts';
import {
	changesOf,
	deleteAmountChange,
	saveAmountChange,
	type AmountOwner
} from '../../../src/lib/server/services/amount-changes.ts';
import { budgetOrders } from '../../../src/lib/server/services/budget-orders.ts';
import { cashBalances, createAccount } from '../../../src/lib/server/services/accounts.ts';
import { listPending, resolvePending } from '../../../src/lib/server/services/pending.ts';
import {
	createSecurity,
	listTrades,
	setPrice
} from '../../../src/lib/server/services/portfolio.ts';
import {
	createRecurring,
	deleteRecurring,
	getRecurring,
	listRecurring,
	runRecurring,
	upcomingRecurring,
	updateRecurring,
	type RecurringInput
} from '../../../src/lib/server/services/recurring.ts';
import {
	createSavingsPlan,
	deleteSavingsPlan,
	getSavingsPlan,
	listSavingsPlans,
	runSavingsPlans,
	updateSavingsPlan,
	type SavingsPlanInput
} from '../../../src/lib/server/services/savings-plans.ts';
import {
	createTransaction,
	deleteTransaction,
	listTransactions
} from '../../../src/lib/server/services/transactions.ts';
import { createHousehold } from '../../fixtures/data.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
let h: ReturnType<typeof createHousehold>;
beforeEach(() => {
	test = createTestDb();
	h = createHousehold(test.db);
});
afterEach(() => test.cleanup());

const subscription = (extra: Partial<RecurringInput> = {}): RecurringInput => ({
	name: 'Filmdienst',
	type: 'expense',
	accountId: h.giro,
	toAccountId: null,
	amountCents: cents(1_399),
	categoryId: h.category('Miete'),
	payee: null,
	interval: 'monthly',
	dayOfMonth: 1,
	startDate: '2026-11-01',
	endDate: null,
	isSubscription: true,
	cancelByDate: null,
	active: true,
	...extra
});

const plan = (owner: AmountOwner, validFrom: string, amount: number) => {
	const result = saveAmountChange(test.db, owner, { validFrom, amountCents: cents(amount) });
	if (!result.ok) throw new Error(JSON.stringify(result.errors));
	return result.id;
};
const booked = () =>
	listTransactions(test.db)
		.rows.map((row) => [row.date, row.amountCents] as const)
		.reverse();

describe('planned amounts of standing orders', () => {
	it('book the old amount before the day and the new one from the day on', () => {
		const recurringId = createRecurring(test.db, subscription());
		runRecurring(test.db, '2026-11-01', true);
		plan({ recurringId }, '2027-01-01', 1_599);
		runRecurring(test.db, '2026-12-01', true);
		runRecurring(test.db, '2027-01-01', true);
		runRecurring(test.db, '2027-02-01', true);
		expect(booked()).toEqual([
			['2026-11-01', -1_399],
			['2026-12-01', -1_399],
			['2027-01-01', -1_599],
			['2027-02-01', -1_599]
		]);
	});

	it('catch up missed runs with the amount of each due date, up and down again', () => {
		const recurringId = createRecurring(test.db, subscription());
		plan({ recurringId }, '2027-02-15', 999);
		plan({ recurringId }, '2026-12-15', 1_599);
		// the server was off from November to March
		expect(runRecurring(test.db, '2027-03-10', true).booked).toBe(5);
		expect(booked()).toEqual([
			['2026-11-01', -1_399],
			['2026-12-01', -1_399],
			['2027-01-01', -1_599],
			['2027-02-01', -1_599],
			['2027-03-01', -999]
		]);
	});

	it('leave existing bookings alone when the day is in the past', () => {
		const recurringId = createRecurring(test.db, subscription());
		runRecurring(test.db, '2027-01-01', true);
		plan({ recurringId }, '2026-12-01', 1_599);
		runRecurring(test.db, '2027-02-01', true);
		expect(booked().map(([, amount]) => amount)).toEqual([-1_399, -1_399, -1_399, -1_599]);
	});

	it('work for transfers on both accounts', () => {
		const recurringId = createRecurring(
			test.db,
			subscription({
				name: 'Sparrate',
				type: 'transfer',
				toAccountId: h.savings,
				categoryId: null,
				amountCents: cents(20_000)
			})
		);
		plan({ recurringId }, '2026-12-01', 25_000);
		runRecurring(test.db, '2026-12-01', true);
		// 1.000 − 200 − 250 and 5.000 + 200 + 250
		expect(cashBalances(test.db).get(h.giro)).toBe(55_000);
		expect(cashBalances(test.db).get(h.savings)).toBe(545_000);
	});

	it('show the amount of the day in lists and the amount of the due date in the outlook', () => {
		const recurringId = createRecurring(test.db, subscription());
		runRecurring(test.db, '2026-12-01', true);
		plan({ recurringId }, '2027-01-01', 1_599);
		expect(getRecurring(test.db, recurringId, '2026-12-31')?.amountCents).toBe(1_399);
		expect(getRecurring(test.db, recurringId, '2027-01-01')?.amountCents).toBe(1_599);
		expect(listRecurring(test.db, '2026-12-31')[0].amountCents).toBe(1_399);
		expect(upcomingRecurring(test.db, '2027-01-03')[0].amountCents).toBe(1_599);
	});

	it('change waiting bookings from that day on, and only those', () => {
		const recurringId = createRecurring(test.db, subscription());
		runRecurring(test.db, '2027-01-01', false);
		const id = plan({ recurringId }, '2026-12-15', 1_599);
		// the list shows what will be booked
		expect(listPending(test.db).map((p) => [p.dueDate, p.amountCents])).toEqual([
			['2026-11-01', 1_399],
			['2026-12-01', 1_399],
			['2027-01-01', 1_599]
		]);
		resolvePending(test.db, listPending(test.db).find((p) => p.dueDate === '2027-01-01')!.id, true);
		resolvePending(test.db, listPending(test.db).find((p) => p.dueDate === '2026-12-01')!.id, true);
		expect(booked()).toEqual([
			['2026-12-01', -1_399],
			['2027-01-01', -1_599]
		]);
		// removing the change brings the old amount back for what still waits
		runRecurring(test.db, '2027-02-01', false);
		deleteAmountChange(test.db, id);
		resolvePending(test.db, listPending(test.db).find((p) => p.dueDate === '2027-02-01')!.id, true);
		expect(booked().at(-1)).toEqual(['2027-02-01', -1_399]);
	});

	it('are removed together with the standing order, bookings stay', () => {
		const recurringId = createRecurring(test.db, subscription());
		plan({ recurringId }, '2026-12-01', 1_599);
		runRecurring(test.db, '2026-12-01', true);
		deleteRecurring(test.db, recurringId);
		expect(changesOf(test.db, { recurringId })).toEqual([]);
		expect(booked()).toHaveLength(2);
	});
});

describe('entering a planned amount', () => {
	it('allows one amount per day and can be corrected', () => {
		const recurringId = createRecurring(test.db, subscription());
		const id = plan({ recurringId }, '2027-02-01', 1_599);
		plan({ recurringId }, '2027-06-01', 1_799);
		expect(
			saveAmountChange(
				test.db,
				{ recurringId },
				{
					validFrom: '2027-02-01',
					amountCents: cents(1)
				}
			)
		).toEqual({
			ok: false,
			errors: { validFrom: 'Für diesen Tag gibt es schon einen neuen Betrag.' }
		});
		expect(
			saveAmountChange(
				test.db,
				{ recurringId },
				{
					id,
					validFrom: '2027-03-01',
					amountCents: cents(1_699)
				}
			).ok
		).toBe(true);
		expect(
			changesOf(test.db, { recurringId }).map((c) => [c.id === id, c.validFrom, c.amountCents])
		).toEqual([
			[true, '2027-03-01', 1_699],
			[false, '2027-06-01', 1_799]
		]);
	});

	it('must be after the first and before the last run', () => {
		const recurringId = createRecurring(test.db, subscription({ endDate: '2027-06-30' }));
		const save = (validFrom: string) =>
			saveAmountChange(test.db, { recurringId }, { validFrom, amountCents: cents(1_599) });
		expect(save('2026-11-01')).toMatchObject({
			ok: false,
			errors: { validFrom: expect.any(String) }
		});
		expect(save('2027-07-01')).toMatchObject({
			ok: false,
			errors: { validFrom: expect.any(String) }
		});
		expect(save('2026-11-02').ok).toBe(true);
		expect(save('2027-06-30').ok).toBe(true);
	});

	it('is refused when the standing order or the change is gone', () => {
		const recurringId = createRecurring(test.db, subscription());
		const other = createRecurring(test.db, subscription({ name: 'Zeitung' }));
		const id = plan({ recurringId: other }, '2027-02-01', 1_599);
		const input = { validFrom: '2027-03-01', amountCents: cents(1) };
		// a change of another standing order
		expect(saveAmountChange(test.db, { recurringId }, { id, ...input }).ok).toBe(false);
		deleteRecurring(test.db, recurringId);
		expect(saveAmountChange(test.db, { recurringId }, input).ok).toBe(false);
	});
});

describe('a new amount in the form of the standing order', () => {
	it('applies from today, keeps the old amount in the history and later changes', () => {
		const recurringId = createRecurring(test.db, subscription());
		runRecurring(test.db, '2026-12-01', true);
		plan({ recurringId }, '2027-06-01', 1_999);
		updateRecurring(
			test.db,
			recurringId,
			subscription({ amountCents: cents(1_499) }),
			'2026-12-24'
		);
		expect(changesOf(test.db, { recurringId })).toMatchObject([
			{ validFrom: '2026-12-24', amountCents: 1_499 },
			{ validFrom: '2027-06-01', amountCents: 1_999 }
		]);
		expect(getRecurring(test.db, recurringId, '2026-12-23')?.amountCents).toBe(1_399);
		expect(getRecurring(test.db, recurringId, '2026-12-24')?.amountCents).toBe(1_499);
		runRecurring(test.db, '2027-01-01', true);
		expect(booked().map(([, amount]) => amount)).toEqual([-1_399, -1_399, -1_499]);
	});

	it('corrects an amount that was never booked instead of adding a change', () => {
		const recurringId = createRecurring(test.db, subscription({ startDate: '2027-01-01' }));
		const save = (amount: number, today: string) =>
			updateRecurring(
				test.db,
				recurringId,
				subscription({ startDate: '2027-01-01', amountCents: cents(amount) }),
				today
			);
		save(1_299, '2026-12-24');
		expect(changesOf(test.db, { recurringId })).toEqual([]);
		expect(getRecurring(test.db, recurringId, '2026-12-24')?.amountCents).toBe(1_299);
		runRecurring(test.db, '2027-01-01', true);
		save(1_599, '2027-01-05');
		save(1_699, '2027-01-07');
		expect(changesOf(test.db, { recurringId })).toMatchObject([
			{ validFrom: '2027-01-05', amountCents: 1_699 }
		]);
	});

	it('works twice on the day of a booking', () => {
		const recurringId = createRecurring(test.db, subscription());
		runRecurring(test.db, '2026-11-01', true);
		for (const amount of [1_499, 1_599])
			updateRecurring(
				test.db,
				recurringId,
				subscription({ amountCents: cents(amount) }),
				'2026-11-01'
			);
		expect(changesOf(test.db, { recurringId })).toMatchObject([
			{ validFrom: '2026-11-01', amountCents: 1_599 }
		]);
	});

	it('applies to a booking of today that still waits, not to an earlier one', () => {
		const recurringId = createRecurring(test.db, subscription());
		runRecurring(test.db, '2026-12-01', false);
		updateRecurring(
			test.db,
			recurringId,
			subscription({ amountCents: cents(1_499) }),
			'2026-12-01'
		);
		expect(listPending(test.db).map((p) => p.amountCents)).toEqual([1_399, 1_499]);
	});

	it('is not touched when only something else is changed', () => {
		const recurringId = createRecurring(test.db, subscription());
		runRecurring(test.db, '2026-11-01', true);
		plan({ recurringId }, '2026-12-01', 1_599);
		// the form shows the amount of today and sends it back
		const shown = getRecurring(test.db, recurringId, '2026-12-24')!;
		updateRecurring(
			test.db,
			recurringId,
			subscription({ name: 'Neu', amountCents: shown.amountCents }),
			'2026-12-24'
		);
		expect(changesOf(test.db, { recurringId })).toHaveLength(1);
		expect(getRecurring(test.db, recurringId, '2026-11-15')).toMatchObject({
			name: 'Neu',
			amountCents: 1_399
		});
	});
});

describe('planned amounts of savings plans', () => {
	let depot: string;
	let etf: string;
	beforeEach(() => {
		depot = createAccount(test.db, {
			bankId: null,
			name: 'Depot',
			type: 'brokerage',
			openingBalanceCents: cents(0),
			openingDate: '2026-01-01',
			includeInNetWorth: true
		});
		etf = createSecurity(test.db, {
			name: 'Welt-ETF',
			isin: null,
			symbol: null,
			kind: 'etf',
			currency: 'EUR',
			priceFetch: false
		});
		setPrice(test.db, etf, '2026-10-30', priceE4(1_000_000), 'manual');
	});
	const input = (extra: Partial<SavingsPlanInput> = {}): SavingsPlanInput => ({
		accountId: depot,
		securityId: etf,
		amountCents: cents(5_000),
		interval: 'monthly',
		dayOfMonth: 1,
		startDate: '2026-11-01',
		endDate: null,
		fundingAccountId: h.giro,
		active: true,
		...extra
	});
	const buys = () =>
		listTrades(test.db)
			.map((trade) => [trade.date, trade.amountCents, trade.quantity])
			.reverse();

	it('buy for the amount of each due date', () => {
		const savingsPlanId = createSavingsPlan(test.db, input());
		plan({ savingsPlanId }, '2026-12-01', 7_500);
		expect(runSavingsPlans(test.db, '2026-12-01', true).executed).toBe(2);
		// 50 € and 75 € at 100 € per share
		expect(buys()).toEqual([
			['2026-11-01', 5_000, fromMicro(500_000)],
			['2026-12-01', 7_500, fromMicro(750_000)]
		]);
		expect(listSavingsPlans(test.db, '2026-11-30')[0].plan.amountCents).toBe(5_000);
		expect(getSavingsPlan(test.db, savingsPlanId, '2026-12-01')?.amountCents).toBe(7_500);
	});

	it('change waiting purchases including the number of shares', () => {
		const savingsPlanId = createSavingsPlan(test.db, input());
		runSavingsPlans(test.db, '2026-12-01', false);
		plan({ savingsPlanId }, '2026-12-01', 7_500);
		expect(listPending(test.db).map((p) => p.amountCents)).toEqual([5_000, 7_500]);
		for (const item of listPending(test.db)) resolvePending(test.db, item.id, true);
		expect(buys()).toEqual([
			['2026-11-01', 5_000, fromMicro(500_000)],
			['2026-12-01', 7_500, fromMicro(750_000)]
		]);
	});

	it('take a new amount from the form from today on', () => {
		const savingsPlanId = createSavingsPlan(test.db, input());
		runSavingsPlans(test.db, '2026-11-01', true);
		updateSavingsPlan(test.db, savingsPlanId, input({ amountCents: cents(10_000) }), '2026-11-20');
		expect(changesOf(test.db, { savingsPlanId })).toMatchObject([
			{ validFrom: '2026-11-20', amountCents: 10_000 }
		]);
		runSavingsPlans(test.db, '2026-12-01', true);
		expect(buys().map(([, amount]) => amount)).toEqual([5_000, 10_000]);
		deleteSavingsPlan(test.db, savingsPlanId);
		expect(changesOf(test.db, { savingsPlanId })).toEqual([]);
	});
});

describe('a paused standing order', () => {
	it('is not caught up and continues with the amount of that day', () => {
		const recurringId = createRecurring(test.db, subscription());
		runRecurring(test.db, '2026-11-01', true);
		plan({ recurringId }, '2027-02-01', 1_599);
		const save = (active: boolean, today: string) =>
			updateRecurring(
				test.db,
				recurringId,
				subscription({
					active,
					amountCents: getRecurring(test.db, recurringId, today)!.amountCents
				}),
				today
			);
		save(false, '2026-11-20');
		save(true, '2027-02-10');
		runRecurring(test.db, '2027-03-01', true);
		expect(booked()).toEqual([
			['2026-11-01', -1_399],
			['2027-03-01', -1_599]
		]);
	});
});

describe('standing orders of a budget', () => {
	it('count what is booked, waits and is still due in the month, with the amount of the day', () => {
		const categoryId = h.category('Miete');
		const recurringId = createRecurring(test.db, subscription({ dayOfMonth: 15 }));
		createRecurring(test.db, subscription({ name: 'Zeitung', amountCents: cents(2_000) }));
		createRecurring(
			test.db,
			subscription({ name: 'Verein', amountCents: cents(500), active: false })
		);
		createRecurring(
			test.db,
			subscription({ name: 'Woanders', categoryId: h.category('Lebensmittel') })
		);
		plan({ recurringId }, '2027-02-01', 1_599);
		runRecurring(test.db, '2026-11-20', true);
		runRecurring(test.db, '2026-12-01', false);

		// both booked: 13,99 + 20,00
		expect(budgetOrders(test.db, categoryId, '2026-11', '2026-12-10').monthCents).toBe(3_399);
		// one waits for confirmation, one is still due
		expect(budgetOrders(test.db, categoryId, '2026-12', '2026-12-10').monthCents).toBe(3_399);
		const february = budgetOrders(test.db, categoryId, '2027-02', '2026-12-10');
		expect(february.monthCents).toBe(3_599);
		expect(february.changes).toEqual([
			{
				id: recurringId,
				name: 'Filmdienst',
				validFrom: '2027-02-01',
				oldCents: 1_399,
				newCents: 1_599
			}
		]);
		// what the first month with a change costs
		expect(february.afterChange).toEqual({ month: '2027-02', cents: 3_599 });
	});

	it('include sub-categories and leave out deleted bookings and other expenses', () => {
		createRecurring(test.db, subscription());
		runRecurring(test.db, '2026-11-01', true);
		createTransaction(test.db, {
			type: 'expense',
			accountId: h.giro,
			date: '2026-11-02',
			amountCents: cents(10_000),
			categoryId: h.category('Miete')
		});
		const parent = h.category('Wohnen');
		expect(budgetOrders(test.db, parent, '2026-11', '2026-11-03')).toEqual({
			count: 1,
			monthCents: 1_399,
			changes: [],
			afterChange: null
		});
		const booking = listTransactions(test.db).rows.find((r) => r.amountCents === -1_399)!;
		deleteTransaction(test.db, booking.id);
		expect(budgetOrders(test.db, parent, '2026-11', '2026-11-03').monthCents).toBe(0);
	});
});
