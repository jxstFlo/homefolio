import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { transactions, walletPayments } from '../../../src/lib/db/schema.ts';
import { isUuid } from '../../../src/lib/ids.ts';
import { cents } from '../../../src/lib/money/index.ts';
import { createAccount, createBank } from '../../../src/lib/server/services/accounts.ts';
import { badgeCount } from '../../../src/lib/server/services/notifications.ts';
import {
	createTransaction,
	deleteTransaction,
	getTransaction,
	listTransactions,
	updateTransaction
} from '../../../src/lib/server/services/transactions.ts';
import {
	afterWalletBooking,
	dismissWalletPayment,
	listOpenWalletPayments,
	openWalletPayment,
	receiveWalletPayments,
	restoreWalletPayment
} from '../../../src/lib/server/services/wallet-payments.ts';
import { walletAnswer } from '../../../src/lib/server/wallet-answer.ts';
import { createHousehold } from '../../fixtures/data.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
let household: ReturnType<typeof createHousehold>;
const NOW = new Date('2026-12-27T20:00:00Z');
const receive = (...lines: string[]) => receiveWalletPayments(test.db, lines.join('\n'), NOW);
const rows = () => listTransactions(test.db).rows;

const BAKER = '2026-12-27T18:32:05+01:00;12,50 €;Visa Debit;Bäcker Schmidt';
const KIOSK = '2026-12-27T19:00:00+01:00;3,20 €;Visa Debit;Kiosk';

beforeEach(() => {
	test = createTestDb();
	household = createHousehold(test.db);
});
afterEach(() => test.cleanup());

function addAccount(name: string, bank: string | null, type: 'checking' | 'credit_card') {
	return createAccount(test.db, {
		name,
		bankId: bank && createBank(test.db, { name: bank, short: null, color: null }),
		type,
		openingBalanceCents: cents(0),
		openingDate: '2026-01-01',
		includeInNetWorth: true
	});
}

function book(payee: string, category: string, amount = 100, date = '2026-12-01') {
	return createTransaction(test.db, {
		type: 'expense',
		accountId: household.giro,
		date,
		amountCents: cents(amount),
		payee,
		categoryId: household.category(category)
	}).id;
}

describe('booking payments with the phone', () => {
	it('books a payment on the only account, on the day of the payment', () => {
		const result = receive(BAKER);
		expect(result.waiting).toBe(0);
		expect(rows()).toMatchObject([
			{ date: '2026-12-27', amountCents: -1250, payee: 'Bäcker Schmidt', accountId: household.giro }
		]);
		expect(isUuid(rows()[0].id)).toBe(true);
		expect(walletAnswer(test.db, result)).toMatch(/^12,50\s€ gebucht \(Bäcker Schmidt · Giro\)\.$/);
	});

	it('the whole list comes every time: only the new payment is booked', () => {
		receive(BAKER);
		expect(receive(BAKER).booked).toEqual([]);
		expect(receive(BAKER, KIOSK).booked).toMatchObject([{ payee: 'Kiosk' }]);
		expect(rows()).toHaveLength(2);
		expect(walletAnswer(test.db, receive(BAKER, KIOSK))).toBe('Keine neuen Zahlungen.');
	});

	it('payments without connection arrive later, each on its own day', () => {
		const result = receive('2026-12-24T10:00:00+01:00;5,00 €;Visa Debit;Markt', BAKER, KIOSK);
		expect(rows().map((row) => row.date)).toEqual(['2026-12-27', '2026-12-27', '2026-12-24']);
		// 5,00 + 12,50 + 3,20
		expect(walletAnswer(test.db, result)).toMatch(/^3 Zahlungen gebucht, zusammen 20,70\s€\.$/);
	});

	it('a deleted booking stays deleted', () => {
		receive(BAKER);
		deleteTransaction(test.db, rows()[0].id);
		receive(BAKER);
		expect(rows()).toEqual([]);
		expect(listOpenWalletPayments(test.db)).toEqual([]);
	});

	it('after restoring an older backup the list brings back what is missing, with the same id', () => {
		receive(BAKER);
		const [{ id }] = rows();
		test.db.delete(transactions).run();
		test.db.delete(walletPayments).run();
		receive(BAKER);
		expect(rows().map((row) => row.id)).toEqual([id]);
	});
});

describe('shop → payee and category', () => {
	it('takes payee and category of a known payee', () => {
		book('bäcker schmidt', 'Lebensmittel');
		receive(BAKER);
		expect(rows()[0]).toMatchObject({ payee: 'bäcker schmidt', categoryName: 'Lebensmittel' });
	});

	it('"KIOSK SAGT DANKE" gets the category of "Kiosk", but keeps its name', () => {
		book('Kiosk', 'Lebensmittel');
		receive('2026-12-27T19:00:00+01:00;3,20 €;Visa Debit;KIOSK SAGT DANKE 12');
		expect(rows()[0]).toMatchObject({
			payee: 'KIOSK SAGT DANKE 12',
			categoryName: 'Lebensmittel'
		});
	});

	it('learns from a correction by hand', () => {
		receive('2026-12-20T19:00:00+01:00;3,20 €;Visa Debit;SUMUP *4711');
		const first = getTransaction(test.db, rows()[0].id)!;
		updateTransaction(test.db, first.id, {
			type: 'expense',
			accountId: first.accountId,
			date: first.date,
			amountCents: first.amountCents,
			payee: 'Eisdiele',
			categoryId: household.category('Lebensmittel')
		});
		receive('2026-12-27T19:00:00+01:00;4,00 €;Visa Debit;SUMUP *4711');
		expect(rows()[0]).toMatchObject({ payee: 'Eisdiele', categoryName: 'Lebensmittel' });
	});
});

describe('card → account', () => {
	it('finds the account by its name or its bank', () => {
		const card = addAccount('Kreditkarte', 'Beispielbank', 'credit_card');
		receive('2026-12-27T10:00:00+01:00;1,00 €;Beispielbank Mastercard;A');
		receive('2026-12-27T11:00:00+01:00;2,00 €;Musterbank Debit;B');
		receive('2026-12-27T12:00:00+01:00;4,00 €;Meine Kreditkarte;C');
		const accountOf = (payee: string) => rows().find((row) => row.payee === payee)?.accountId;
		expect(accountOf('A')).toBe(card);
		expect(accountOf('B')).toBe(household.giro);
		expect(accountOf('C')).toBe(card);
	});

	it('asks once for an unknown card, then books everything that waited for it', () => {
		const second = addAccount('Zweitkonto', null, 'checking');
		expect(receive(BAKER, KIOSK)).toEqual({ booked: [], waiting: 2 });
		const open = listOpenWalletPayments(test.db);
		expect(open.map((p) => [p.merchant, p.issue])).toEqual([
			['Kiosk', 'card'],
			['Bäcker Schmidt', 'card']
		]);
		expect(badgeCount(test.db)).toBe(2);
		// no guess in the form
		expect(openWalletPayment(test.db, open[0].id)).toMatchObject({ accountId: null });

		createTransaction(test.db, {
			id: open[0].id,
			type: 'expense',
			accountId: second,
			date: '2026-12-27',
			amountCents: cents(320),
			payee: 'Kiosk'
		});
		afterWalletBooking(test.db, open[0].id, NOW);
		expect(listOpenWalletPayments(test.db)).toEqual([]);
		expect(rows().map((row) => row.accountId)).toEqual([second, second]);

		expect(receive('2026-12-27T20:00:00+01:00;9,00 €;Visa Debit;Kino').booked).toMatchObject([
			{ accountId: second }
		]);
	});

	it('without a card name: the standard account of the settings', async () => {
		addAccount('Zweitkonto', null, 'checking');
		const { setSetting } = await import('../../../src/lib/server/settings.ts');
		setSetting(test.db, 'default_account_id', household.giro);
		receive('2026-12-27T20:00:00+01:00;9,00 €;;Kino');
		expect(rows()[0].accountId).toBe(household.giro);
	});
});

describe('what the app asks about', () => {
	const issues = () => listOpenWalletPayments(test.db).map((p) => p.issue);

	it('missing amount, foreign currency, unreadable or future date', () => {
		receive(
			'2026-12-27T18:00:00+01:00;;Visa Debit;A',
			'2026-12-27T17:00:00+01:00;$14.50;Visa Debit;B',
			'2027-03-01T17:00:00+01:00;5,00 €;Visa Debit;C',
			';5,00 €;Visa Debit;D'
		);
		expect(rows()).toEqual([]);
		expect(issues().sort()).toEqual(['amount', 'currency', 'date', 'date']);
	});

	it('declined and tried again: the second one waits; ten minutes later it is a new purchase', () => {
		receive(BAKER);
		expect(receive(BAKER, BAKER.replace('18:32:05', '18:33:10')).waiting).toBe(1);
		expect(issues()).toEqual(['double']);
		expect(receive(BAKER.replace('18:32:05', '18:45:00')).booked).toHaveLength(1);
		expect(rows()).toHaveLength(2);
	});

	it('already entered by hand on the same day', () => {
		book('Bäcker', 'Lebensmittel', 1250, '2026-12-27');
		receive(BAKER);
		expect(issues()).toEqual(['double']);
		// the same amount on another day is something else
		receive(BAKER.replace('12-27', '12-26'));
		expect(rows()).toHaveLength(2);
	});

	it('dismissed payments do not come back, unless restored', () => {
		receive('2026-12-27T18:00:00+01:00;;Visa Debit;A');
		const [{ id }] = listOpenWalletPayments(test.db);
		dismissWalletPayment(test.db, id, NOW);
		receive('2026-12-27T18:00:00+01:00;;Visa Debit;A');
		expect(issues()).toEqual([]);
		restoreWalletPayment(test.db, id);
		expect(issues()).toEqual(['amount']);
	});

	it('booking a waiting payment settles it, also from the offline queue', () => {
		receive('2026-12-27T17:00:00+01:00;$14.50;Visa Debit;B');
		const [{ id }] = listOpenWalletPayments(test.db);
		const input = {
			id,
			type: 'expense' as const,
			accountId: household.giro,
			date: '2026-12-27',
			amountCents: cents(1310)
		};
		expect(createTransaction(test.db, input).created).toBe(true);
		expect(createTransaction(test.db, input).created).toBe(false);
		expect(issues()).toEqual([]);
		expect(test.db.select().from(transactions).where(eq(transactions.id, id)).all()).toHaveLength(
			1
		);
	});

	it('says in the answer that something waits', () => {
		const result = receive(BAKER, '2026-12-27T17:00:00+01:00;$14.50;Visa Debit;B');
		expect(walletAnswer(test.db, result)).toMatch(
			/^12,50\s€ gebucht \(.+\)\. 1 Zahlung ist noch nicht gebucht\./
		);
	});
});
