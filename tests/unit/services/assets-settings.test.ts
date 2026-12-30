import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBackup } from '../../../src/lib/db/backup.ts';
import { cents } from '../../../src/lib/money/index.ts';
import {
	createSession,
	deleteOtherSessions,
	deleteSessionById,
	listSessions,
	validateSession
} from '../../../src/lib/server/auth/sessions.ts';
import { changePassword, createUser, verifyLogin } from '../../../src/lib/server/auth/users.ts';
import { RestoreError, verifyBackupFile } from '../../../src/lib/server/restore.ts';
import {
	AccountError,
	cashBalances,
	createAccount,
	deleteValuation,
	listValuations,
	setValuation
} from '../../../src/lib/server/services/accounts.ts';
import {
	exportAllJson,
	exportTransactionsCsv
} from '../../../src/lib/server/services/data-export.ts';
import {
	createGoal,
	deleteGoal,
	goalOverview,
	updateGoal
} from '../../../src/lib/server/services/goals.ts';
import { netWorthSeries, rebuildSnapshots } from '../../../src/lib/server/services/snapshots.ts';
import { createTransaction } from '../../../src/lib/server/services/transactions.ts';
import { createHousehold } from '../../fixtures/data.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
let h: ReturnType<typeof createHousehold>;
beforeEach(() => {
	test = createTestDb();
	h = createHousehold(test.db);
});
afterEach(() => test.cleanup());

const account = (name: string, type: 'asset' | 'loan', opening: number) =>
	createAccount(test.db, {
		name,
		bankId: null,
		type,
		openingBalanceCents: cents(opening),
		openingDate: '2026-01-01',
		includeInNetWorth: true
	});

describe('assets and loans', () => {
	it('an asset is worth its latest valuation', () => {
		const car = account('Auto', 'asset', 1_500_000);
		expect(cashBalances(test.db).get(car)).toBe(1_500_000);
		setValuation(test.db, car, '2026-06-01', cents(1_350_000), 'Schätzung');
		setValuation(test.db, car, '2026-11-01', cents(1_280_000), null);
		expect(cashBalances(test.db).get(car)).toBe(1_280_000);
		expect(cashBalances(test.db, '2026-08-01').get(car)).toBe(1_350_000);
		expect(cashBalances(test.db, '2026-03-01').get(car)).toBe(1_500_000);
		expect(listValuations(test.db, car).map((v) => v.date)).toEqual(['2026-11-01', '2026-06-01']);
	});

	it('a second valuation on the same day replaces the first', () => {
		const car = account('Auto', 'asset', 1_500_000);
		setValuation(test.db, car, '2026-06-01', cents(1_350_000), null);
		setValuation(test.db, car, '2026-06-01', cents(1_300_000), null);
		expect(listValuations(test.db, car)).toHaveLength(1);
		deleteValuation(test.db, listValuations(test.db, car)[0].id);
		expect(cashBalances(test.db).get(car)).toBe(1_500_000);
	});

	it('a loan shrinks with repayments booked after the last entered remaining debt', () => {
		const loan = account('Autokredit', 'loan', -1_000_000);
		const repay = (date: string) =>
			createTransaction(test.db, {
				type: 'transfer',
				accountId: h.giro,
				toAccountId: loan,
				date,
				amountCents: cents(30_000)
			});
		repay('2026-02-01');
		// −10.000 € + 300 € = −9.700 €
		expect(cashBalances(test.db).get(loan)).toBe(-970_000);
		// the bank statement says 9.650 € are left on 1 March (interest was booked in between)
		setValuation(test.db, loan, '2026-03-01', cents(-965_000), null);
		repay('2026-03-01'); // same day: already part of the statement
		repay('2026-04-01');
		expect(cashBalances(test.db).get(loan)).toBe(-935_000);
	});

	it('are part of the net worth history', () => {
		const car = account('Auto', 'asset', 1_500_000);
		account('Kredit', 'loan', -1_000_000);
		setValuation(test.db, car, '2026-01-03', cents(1_400_000), null);
		rebuildSnapshots(test.db, '2026-01-03');
		// household 6.050 € + car − loan 10.000 €
		expect(netWorthSeries(test.db).map((p) => p.valueCents)).toEqual([
			1_105_000, 1_105_000, 1_005_000
		]);
	});

	it('normal accounts have no valuations', () => {
		expect(() => setValuation(test.db, h.giro, '2026-06-01', cents(1), null)).toThrow(AccountError);
	});
});

describe('goals', () => {
	it('measure linked accounts and forecast with the recent savings rate', () => {
		// Tagesgeld: 5.000 € opening on 1 Jan; +500 € on each of 16 Aug, 15 Sep and 15 Oct
		for (const date of ['2026-08-16', '2026-09-15', '2026-10-15']) {
			createTransaction(test.db, {
				type: 'transfer',
				accountId: h.giro,
				toAccountId: h.savings,
				date,
				amountCents: cents(50_000)
			});
		}
		const id = createGoal(test.db, {
			name: 'Notgroschen',
			targetCents: cents(1_000_000),
			targetDate: null,
			accountIds: [h.savings]
		});
		const [goal] = goalOverview(test.db, '2026-11-14');
		// window starts on 16 Aug (value already includes that day's 500 €) → +1.000 € in 90 days → 333,33 € per month
		expect(goal).toMatchObject({
			id,
			currentCents: 650_000,
			progressBp: 6_500,
			remainingCents: 350_000,
			monthlyRateCents: 33_333,
			monthsNeeded: 11,
			expectedDate: '2027-10-14',
			accountNames: ['Tagesgeld']
		});
	});

	it('use the whole net worth when no account is linked', () => {
		createGoal(test.db, {
			name: 'Erste 10.000',
			targetCents: cents(1_000_000),
			targetDate: '2030-01-01',
			accountIds: []
		});
		const [goal] = goalOverview(test.db, '2026-11-14');
		expect(goal.currentCents).toBe(605_000);
		expect(goal.accountNames).toEqual([]);
		// flat history → no positive rate → no forecast, not on track
		expect(goal).toMatchObject({ monthlyRateCents: 0, monthsNeeded: null, onTrack: false });
	});

	it('can be changed and deleted', () => {
		const id = createGoal(test.db, {
			name: 'Urlaub',
			targetCents: cents(200_000),
			targetDate: null,
			accountIds: []
		});
		updateGoal(test.db, id, {
			name: 'Urlaub 2027',
			targetCents: cents(605_000),
			targetDate: null,
			accountIds: []
		});
		expect(goalOverview(test.db, '2026-11-14')[0]).toMatchObject({
			name: 'Urlaub 2027',
			reached: true
		});
		deleteGoal(test.db, id);
		expect(goalOverview(test.db, '2026-11-14')).toEqual([]);
	});
});

describe('export', () => {
	beforeEach(() => {
		createTransaction(test.db, {
			type: 'expense',
			accountId: h.giro,
			date: '2026-11-14',
			amountCents: cents(5_430),
			payee: 'Supermarkt',
			tags: ['Wocheneinkauf'],
			splits: [
				{ categoryId: h.category('Lebensmittel'), amountCents: cents(4_180) },
				{ categoryId: h.category('Gesundheit'), amountCents: cents(1_250) }
			]
		});
		createTransaction(test.db, {
			type: 'expense',
			accountId: h.giro,
			date: '2026-11-01',
			amountCents: cents(72_000),
			categoryId: h.category('Miete')
		});
	});

	it('writes all bookings as CSV, one row per split part', () => {
		const lines = exportTransactionsCsv(test.db).slice(1).trim().split('\r\n');
		expect(lines).toEqual([
			'Datum;Konto;Art;Betrag;Kategorie;Empfänger;Notiz;Tags',
			'14.11.2026;Giro;Ausgabe;-41,80;Lebensmittel;Supermarkt;;Wocheneinkauf',
			'14.11.2026;Giro;Ausgabe;-12,50;Gesundheit;Supermarkt;;Wocheneinkauf',
			'01.11.2026;Giro;Ausgabe;-720,00;Wohnen › Miete;;;'
		]);
	});

	it('writes all data as JSON without the login', async () => {
		await createUser(test.db, 'geheim-123');
		const data = JSON.parse(exportAllJson(test.db, 'test'));
		expect(data.version).toBe('test');
		// 1 unit = 10^18, not a million (see src/lib/money)
		expect(data.hint).toContain('Stückzahlen in Trillionstel');
		expect(data.tables.transactions).toHaveLength(2);
		expect(data.tables.accounts).toHaveLength(3);
		expect(data.tables.users).toBeUndefined();
		expect(data.tables.sessions).toBeUndefined();
		expect(JSON.stringify(data)).not.toContain('argon2');
	});
});

describe('restore check', () => {
	it('accepts a backup of this app', async () => {
		await createUser(test.db, 'geheim-123');
		const backup = createBackup(test.db.$client, test.backupDir, 'manuell');
		expect(() => verifyBackupFile(backup.path)).not.toThrow();
	});

	it('rejects other files and backups without a login', () => {
		const junk = path.join(test.dir, 'urlaub.jpg');
		fs.writeFileSync(junk, 'kein SQLite');
		expect(() => verifyBackupFile(junk)).toThrow(RestoreError);
		expect(() => verifyBackupFile(path.join(test.dir, 'fehlt.db'))).toThrow(RestoreError);
		const empty = createBackup(test.db.$client, test.backupDir, 'manuell');
		expect(() => verifyBackupFile(empty.path)).toThrow(/kein Passwort/);
	});
});

describe('devices and password', () => {
	it('lists devices and signs the others out', async () => {
		const user = await createUser(test.db, 'geheim-123');
		const phone = createSession(
			test.db,
			user.id,
			'Mozilla/5.0 (iPhone) Safari/604.1',
			new Date('2026-11-10T10:00:00Z')
		);
		const mac = createSession(
			test.db,
			user.id,
			'Mozilla/5.0 (Macintosh) Chrome/140.0 Safari/537.36',
			new Date('2026-11-14T10:00:00Z')
		);
		const sessions = listSessions(test.db, user.id);
		expect(sessions.map((s) => s.deviceLabel)).toEqual(['Mac · Chrome', 'iPhone · Safari']);

		expect(deleteOtherSessions(test.db, user.id, sessions[0].id)).toBe(1);
		expect(validateSession(test.db, phone.token)).toBeNull();
		expect(validateSession(test.db, mac.token, new Date('2026-11-14T11:00:00Z'))).not.toBeNull();

		deleteSessionById(test.db, user.id, sessions[0].id);
		expect(listSessions(test.db, user.id)).toHaveLength(0);
	});

	it('changes the password only with the correct current one', async () => {
		const user = await createUser(test.db, 'geheim-123');
		expect(await changePassword(test.db, user.id, 'falsch', 'neues-passwort')).toBe(false);
		expect(await verifyLogin(test.db, 'geheim-123')).not.toBeNull();
		expect(await changePassword(test.db, user.id, 'geheim-123', 'neues-passwort')).toBe(true);
		expect(await verifyLogin(test.db, 'geheim-123')).toBeNull();
		expect(await verifyLogin(test.db, 'neues-passwort')).not.toBeNull();
	});
});
