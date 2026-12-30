// The app must refuse steps that
// would leave data behind that no longer fits together.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { accounts, pendingBookings } from '../../../src/lib/db/schema.ts';
import { cents, priceE4, units } from '../../../src/lib/money/index.ts';
import {
	createAccount,
	deleteAccount,
	getAccount
} from '../../../src/lib/server/services/accounts.ts';
import {
	createCategory,
	getCategory,
	mergeCategories,
	updateCategory
} from '../../../src/lib/server/services/categories.ts';
import { createBudget } from '../../../src/lib/server/services/budgets.ts';
import { listPending, resolvePending } from '../../../src/lib/server/services/pending.ts';
import {
	createSecurity,
	createTrade,
	deleteTrade,
	depotTotals,
	type TradeInput
} from '../../../src/lib/server/services/portfolio.ts';
import {
	createRecurring,
	runRecurring,
	type RecurringInput
} from '../../../src/lib/server/services/recurring.ts';
import { createSavingsPlan } from '../../../src/lib/server/services/savings-plans.ts';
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

const depot = (name = 'Depot') =>
	createAccount(test.db, {
		name,
		bankId: null,
		type: 'brokerage',
		openingBalanceCents: cents(0),
		openingDate: '2026-01-01',
		includeInNetWorth: true
	});
const security = (name = 'Welt-ETF') =>
	createSecurity(test.db, {
		name,
		isin: null,
		symbol: null,
		kind: 'etf',
		currency: 'EUR',
		priceFetch: false
	});
const trade = (accountId: string, securityId: string, extra: Partial<TradeInput> = {}) => ({
	accountId,
	securityId,
	date: '2026-11-02',
	type: 'buy' as const,
	quantity: units(10),
	price: priceE4(1_000_000),
	amountCents: null,
	feesCents: cents(0),
	taxesCents: cents(0),
	splitRatio: null,
	note: null,
	cashAccountId: null,
	...extra
});
const order = (extra: Partial<RecurringInput> = {}): RecurringInput => ({
	name: 'Miete',
	type: 'expense',
	accountId: h.giro,
	toAccountId: null,
	amountCents: cents(80_000),
	categoryId: h.category('Miete'),
	payee: null,
	interval: 'monthly',
	dayOfMonth: 1,
	startDate: '2026-12-01',
	endDate: null,
	isSubscription: false,
	cancelByDate: null,
	active: true,
	...extra
});

describe('deleting an account that is still needed', () => {
	it('refuses a depot with purchases and keeps it', () => {
		const id = depot();
		createTrade(test.db, trade(id, security()));
		expect(() => deleteAccount(test.db, id)).toThrow(/Käufe/);
		expect(getAccount(test.db, id)).toBeDefined();
		expect(depotTotals(test.db).valueCents).toBe(100_000);
	});

	it('allows it once the purchases are deleted', () => {
		const id = depot();
		const buy = createTrade(test.db, trade(id, security()));
		deleteTrade(test.db, buy);
		deleteAccount(test.db, id);
		expect(getAccount(test.db, id)).toBeUndefined();
	});

	it('refuses the depot and the paying account of a savings plan', () => {
		const id = depot();
		createSavingsPlan(test.db, {
			accountId: id,
			securityId: security(),
			amountCents: cents(20_000),
			interval: 'monthly',
			dayOfMonth: 1,
			startDate: '2027-01-01',
			endDate: null,
			fundingAccountId: h.cash,
			active: true
		});
		expect(() => deleteAccount(test.db, id)).toThrow(/Sparplan/);
		expect(() => deleteAccount(test.db, h.cash)).toThrow(/Sparplan/);
	});

	it('refuses both accounts of a standing order and names it', () => {
		createRecurring(
			test.db,
			order({ type: 'transfer', categoryId: null, toAccountId: h.savings, name: 'Sparen' })
		);
		expect(() => deleteAccount(test.db, h.giro)).toThrow(/Dauerauftrag „Sparen“/);
		expect(() => deleteAccount(test.db, h.savings)).toThrow(/Dauerauftrag „Sparen“/);
	});

	it('refuses the account a credit card is paid from', () => {
		const card = createAccount(test.db, {
			name: 'Reisekarte',
			bankId: null,
			type: 'credit_card',
			openingBalanceCents: cents(0),
			openingDate: '2026-01-01',
			includeInNetWorth: true
		});
		test.db
			.update(accounts)
			.set({ settlementDay: 5, settlementAccountId: h.giro })
			.where(eq(accounts.id, card))
			.run();
		expect(() => deleteAccount(test.db, h.giro)).toThrow(/„Reisekarte“/);
		// without the card nothing holds it back
		deleteAccount(test.db, card);
		deleteAccount(test.db, h.giro);
		expect(getAccount(test.db, h.giro)).toBeUndefined();
	});
});

describe('changing a category between expense and income', () => {
	const input = (id: string, kind: 'income' | 'expense') => {
		const { name, parentId, color, icon } = getCategory(test.db, id)!;
		return { name, parentId, color, icon, kind };
	};
	const fresh = (parentId: string | null = null) =>
		createCategory(test.db, {
			name: 'Neu',
			kind: 'expense',
			parentId,
			color: '#112233',
			icon: 'tag'
		});

	it('is possible while nothing uses it', () => {
		const id = fresh();
		updateCategory(test.db, id, input(id, 'income'));
		expect(getCategory(test.db, id)?.kind).toBe('income');
	});

	it('is refused with a booking, also in a subcategory', () => {
		const parent = fresh();
		const child = fresh(parent);
		const booking = createTransaction(test.db, {
			type: 'expense',
			accountId: h.giro,
			date: '2026-11-14',
			amountCents: cents(1_000),
			categoryId: child
		});
		expect(() => updateCategory(test.db, parent, input(parent, 'income'))).toThrow(/Buchungen/);
		expect(getCategory(test.db, child)?.kind).toBe('expense');
		// renaming still works
		updateCategory(test.db, parent, { ...input(parent, 'expense'), name: 'Umbenannt' });
		// and once the booking is gone, so does the change
		deleteTransaction(test.db, booking.id);
		updateCategory(test.db, parent, input(parent, 'income'));
		expect(getCategory(test.db, child)?.kind).toBe('income');
	});

	it('is refused with a budget, a standing order or a split', () => {
		const withBudget = fresh();
		createBudget(
			test.db,
			{ categoryId: withBudget, amountCents: cents(5_000), rollover: false },
			'2026-12'
		);
		expect(() => updateCategory(test.db, withBudget, input(withBudget, 'income'))).toThrow();
		const withOrder = fresh();
		createRecurring(test.db, order({ categoryId: withOrder }));
		expect(() => updateCategory(test.db, withOrder, input(withOrder, 'income'))).toThrow();
		const withSplit = fresh();
		createTransaction(test.db, {
			type: 'expense',
			accountId: h.giro,
			date: '2026-11-14',
			amountCents: cents(1_000),
			splits: [
				{ categoryId: withSplit, amountCents: cents(400) },
				{ categoryId: h.category('Miete'), amountCents: cents(600) }
			]
		});
		expect(() => updateCategory(test.db, withSplit, input(withSplit, 'income'))).toThrow();
	});
});

describe('confirming a waiting standing order', () => {
	it('uses the new category when the old one was merged in the meantime', () => {
		createRecurring(test.db, order());
		runRecurring(test.db, '2026-12-01', false);
		mergeCategories(test.db, h.category('Miete'), h.category('Freizeit'));
		const [waiting] = listPending(test.db);
		resolvePending(test.db, waiting.id, true);
		expect(listTransactions(test.db).rows).toMatchObject([
			{ amountCents: -80_000, categoryName: 'Freizeit' }
		]);
		expect(test.db.select().from(pendingBookings).all()).toHaveLength(0);
	});
});
