import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recurringJob } from '../../../src/jobs/recurring-run.ts';
import { cents } from '../../../src/lib/money/index.ts';
import {
	configureAutomation,
	runAccountAutomation
} from '../../../src/lib/server/services/account-automation.ts';
import {
	cashBalances,
	createAccount,
	getAccount
} from '../../../src/lib/server/services/accounts.ts';
import {
	createTransaction,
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

describe('credit card settlement', () => {
	let card: string;
	const spend = (date: string, amount: number) =>
		createTransaction(test.db, {
			type: 'expense',
			accountId: card,
			date,
			amountCents: cents(amount),
			categoryId: h.category('Freizeit')
		});

	beforeEach(() => {
		card = createAccount(test.db, {
			name: 'Kreditkarte',
			bankId: h.bank,
			type: 'credit_card',
			openingBalanceCents: cents(0),
			openingDate: '2026-01-01',
			includeInNetWorth: true
		});
		configureAutomation(
			test.db,
			card,
			{ settlementDay: 15, settlementAccountId: h.giro },
			'2026-11-01'
		);
	});

	it('debits the open amount from the chosen account on the settlement day', () => {
		spend('2026-11-03', 12_050);
		spend('2026-11-10', 3_000);
		expect(runAccountAutomation(test.db, '2026-11-14').settlements).toBe(0);
		// a purchase on the settlement day itself belongs to the next statement
		spend('2026-11-15', 999);
		expect(runAccountAutomation(test.db, '2026-11-15')).toMatchObject({
			settlements: 1,
			errors: []
		});

		// 120,50 + 30,00 = 150,50 € move from Giro to the card
		expect(cashBalances(test.db).get(h.giro)).toBe(100_000 - 15_050);
		expect(cashBalances(test.db).get(card)).toBe(-999);
		expect(getAccount(test.db, card)?.nextSettlementDate).toBe('2026-12-15');
		expect(runAccountAutomation(test.db, '2026-11-20').settlements).toBe(0);
	});

	it('books nothing when nothing is open', () => {
		expect(runAccountAutomation(test.db, '2026-11-15').settlements).toBe(0);
		expect(listTransactions(test.db).rows).toHaveLength(0);
		expect(getAccount(test.db, card)?.nextSettlementDate).toBe('2026-12-15');
	});

	it('catches up month by month', () => {
		spend('2026-11-03', 10_000);
		spend('2026-12-01', 5_000);
		expect(runAccountAutomation(test.db, '2027-01-02').settlements).toBe(2);
		const transfers = listTransactions(test.db, { type: 'transfer' }).rows.map((r) => [
			r.date,
			r.amountCents
		]);
		expect(transfers).toEqual([
			['2026-12-15', -5_000],
			['2026-11-15', -10_000]
		]);
		expect(cashBalances(test.db).get(card)).toBe(0);
	});

	it('runs with the nightly job', () => {
		spend('2026-11-03', 10_000);
		expect(recurringJob(test.db, '2026-11-15')).toBe(
			'0 gebucht, 0 zur Bestätigung vorgemerkt, 1 Kreditkarten ausgeglichen'
		);
	});

	it('is only available for credit cards and can be switched off', () => {
		configureAutomation(
			test.db,
			h.giro,
			{ settlementDay: 15, settlementAccountId: h.savings },
			'2026-11-01'
		);
		expect(getAccount(test.db, h.giro)?.settlementDay).toBeNull();
		configureAutomation(
			test.db,
			card,
			{ settlementDay: null, settlementAccountId: null },
			'2026-11-01'
		);
		spend('2026-11-03', 10_000);
		expect(runAccountAutomation(test.db, '2026-11-15').settlements).toBe(0);
	});
});
