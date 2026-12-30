import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backupJob } from '../../../src/jobs/backup-daily.ts';
import { recurringJob } from '../../../src/jobs/recurring-run.ts';
import { runJob } from '../../../src/jobs/runner.ts';
import { holdingsFromTable } from '../../../src/lib/fund-data/table.ts';
import { t as shortcutTexts } from '../../../src/lib/i18n/shortcuts/index.ts';
import { cents, fromMicro, priceE4 } from '../../../src/lib/money/index.ts';
import { fetchEcbRates } from '../../../src/lib/prices/ecb.ts';
import { yahooAdapter } from '../../../src/lib/prices/yahoo.ts';
import { createUser } from '../../../src/lib/server/auth/users.ts';
import { inLanguage } from '../../../src/lib/server/language.ts';
import { verifyBackupFile } from '../../../src/lib/server/restore.ts';
import { createAccount } from '../../../src/lib/server/services/accounts.ts';
import { backupHealth, backupNotice } from '../../../src/lib/server/services/backup-watch.ts';
import { createBudget } from '../../../src/lib/server/services/budgets.ts';
import {
	budgetNotifications,
	runNotifications,
	savePushSubscription
} from '../../../src/lib/server/services/notifications.ts';
import { createSecurity, createTrade } from '../../../src/lib/server/services/portfolio.ts';
import { createTransaction } from '../../../src/lib/server/services/transactions.ts';
import { receiveWalletPayments } from '../../../src/lib/server/services/wallet-payments.ts';
import { createCategory } from '../../../src/lib/server/services/categories.ts';
import { setSetting } from '../../../src/lib/server/settings.ts';
import { shortcutBooking } from '../../../src/lib/server/shortcut-booking.ts';
import { walletAnswer } from '../../../src/lib/server/wallet-answer.ts';
import { createHousehold } from '../../fixtures/data.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

const english = <T>(task: () => T): T => inLanguage('en', task);
const german = <T>(task: () => T): T => inLanguage('de', task);

let test: TestDb;
beforeEach(() => {
	test = createTestDb();
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
	test.cleanup();
});

describe('push notifications in English', () => {
	function budgetWith(spent: number) {
		const household = createHousehold(test.db);
		const categoryId = household.category('Lebensmittel');
		createBudget(test.db, { categoryId, amountCents: cents(10_000), rollover: false }, '2026-12');
		createTransaction(test.db, {
			type: 'expense',
			accountId: household.giro,
			date: '2026-12-05',
			amountCents: cents(spent),
			categoryId
		});
	}

	it('budgets: name of the category, amounts and month', () => {
		budgetWith(10_500);
		const [message] = english(() => budgetNotifications(test.db, '2026-12-10'));
		expect(message).toMatchObject({
			title: 'Budget “Food” exceeded',
			body: '€105.00 of €100.00 spent (105.00%) – December 2026.'
		});
		// the same key as in German: switching the language does not send it again
		expect(message.key).toBe(german(() => budgetNotifications(test.db, '2026-12-10'))[0].key);
	});

	it('use the language of the settings, not the one of the page that booked', async () => {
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
		const run = () =>
			runNotifications(test.db, '2026-12-10', {
				origin: 'https://finanzen.example',
				fetchImpl: async () => ({ status: 201 })
			});
		setSetting(test.db, 'language', 'en');
		expect(await german(run)).toBe('Nothing new.');
		setSetting(test.db, 'language', 'de');
		expect(await english(run)).toBe('Nichts Neues.');
	});
});

describe('stored German names, found on an English page', () => {
	it('a dividend is booked in the category the app created for it', () => {
		const household = createHousehold(test.db);
		const depot = createAccount(test.db, {
			name: 'Depot',
			bankId: household.bank,
			type: 'brokerage',
			openingBalanceCents: cents(0),
			openingDate: '2026-01-01',
			includeInNetWorth: true
		});
		const securityId = createSecurity(test.db, {
			name: 'Welt-ETF',
			isin: 'IE00TEST0001',
			symbol: null,
			kind: 'etf',
			currency: 'EUR',
			priceFetch: true
		});
		const booking = { feesCents: cents(0), taxesCents: cents(0), splitRatio: null, note: null };
		createTrade(test.db, {
			...booking,
			accountId: depot,
			securityId,
			date: '2026-11-02',
			type: 'buy',
			quantity: fromMicro(10_000_000),
			price: priceE4(1_000_000),
			amountCents: null,
			cashAccountId: null
		});
		english(() =>
			createTrade(test.db, {
				...booking,
				accountId: depot,
				securityId,
				date: '2026-11-10',
				type: 'dividend',
				quantity: null,
				price: null,
				amountCents: cents(2_500),
				cashAccountId: household.giro
			})
		);
		expect(
			test.db.$client.prepare("SELECT category_id FROM transactions WHERE type = 'income'").all()
		).toEqual([{ category_id: household.category('Dividenden') }]);
	});
});

describe('fetching prices in English', () => {
	it('says what went wrong', async () => {
		const status = async () => new Response('', { status: 503 });
		await expect(
			english(() => yahooAdapter(status).getDailyCloses('ABC.DE', '2026-12-01', '2026-12-02'))
		).rejects.toThrow('Fetching the price of ABC.DE failed (HTTP 503)');
		await expect(english(() => fetchEcbRates(status))).rejects.toThrow(
			'ECB rates not reachable (HTTP 503)'
		);
	});

	it('names the missing column of a provider file', () => {
		const rows = [
			['Stand', '01.12.2026'],
			['Name', 'Gewichtung (%)', 'Sektor', 'Marktwährung'],
			['Beispiel AG', '100,00', 'IT', 'EUR']
		];
		expect(() => english(() => holdingsFromTable(rows))).toThrow(
			'The column “Country” is missing in the file'
		);
		expect(() => german(() => holdingsFromTable(rows))).toThrow(
			'In der Datei fehlt die Spalte „Land“'
		);
	});
});

describe('backups in English', () => {
	beforeEach(async () => {
		await createUser(test.db, 'test-passwort-123');
		test.db.$client.prepare('UPDATE users SET created_at = ?').run('2026-12-01T09:00:00.000Z');
	});
	const failWith = (message: string) =>
		runJob(
			test.db,
			'backup:daily',
			() => {
				throw new Error(message);
			},
			() => new Date('2026-12-11T02:00:00Z')
		);
	const now = new Date('2026-12-11T07:00:00Z');

	it('the notice says what is wrong', async () => {
		await failWith('database or disk is full');
		expect(english(() => backupNotice(test.db, test.backupDir, now))).toMatchObject({
			title: 'Backup failed',
			text: 'The storage on the server is full. There is no backup yet.'
		});
	});

	it('a reason stored in one language is shown in the other', async () => {
		const reason = () => backupHealth(test.db, test.backupDir, now).problem?.reason;
		await failWith('Die Sicherung ist beschädigt: row 5 missing from index');
		expect(english(reason)).toBe('The backup is damaged: row 5 missing from index');
		expect(german(reason)).toBe('Die Sicherung ist beschädigt: row 5 missing from index');
		await failWith('The backup is damaged: row 5 missing from index');
		expect(german(reason)).toBe('Die Sicherung ist beschädigt: row 5 missing from index');
	});

	it('file names stay the same, the summary of the job is translated', () => {
		const options = { backupDir: test.backupDir, retentionDays: 30, now };
		expect(english(() => backupJob(test.db, options))).toMatch(
			/^finanzen-auto-2026-12-11_[\d-]+\.db created$/
		);
		expect(english(() => recurringJob(test.db, '2026-12-11'))).toBe(
			'0 booked, 0 waiting for confirmation'
		);
	});

	it('a wrong file is refused with an English message', () => {
		const file = `${test.dir}/wrong.db`;
		fs.writeFileSync(file, 'no database');
		expect(() => english(() => verifyBackupFile(file))).toThrow(
			'This file is not a backup of this app.'
		);
	});
});

describe('answers to Shortcuts in English', () => {
	const book = (input: object) => shortcutBooking(test.db, input, '2026-12-01');

	it('the input is read as before, only the answer is English', () => {
		createHousehold(test.db);
		english(() => {
			expect(book({ betrag: '1.234,50' })).toMatchObject({ input: { amountCents: 123_450 } });
			expect(book({ betrag: 'viel' })).toEqual({
				ok: false,
				error: '“viel” is not an amount. Example: 12.50'
			});
			expect(book({})).toEqual({ ok: false, error: 'Please enter an amount.' });
			expect(book({ betrag: '5', konto: 'Nirgends' })).toEqual({
				ok: false,
				error: 'There is no account “Nirgends”.'
			});
		});
	});

	it('knows standard categories by both names in both languages', () => {
		const categoryId = createHousehold(test.db).category('Supermarkt');
		for (const inIt of [english, german])
			for (const kategorie of ['Groceries', 'Supermarkt', 'superm'])
				expect(inIt(() => book({ betrag: '5', kategorie }))).toMatchObject({
					input: { categoryId }
				});
	});

	it('a shortcut from before the second language still finds the same category', () => {
		const household = createHousehold(test.db);
		const own = (name: string) =>
			createCategory(test.db, {
				name,
				kind: 'expense',
				parentId: null,
				color: '#112233',
				icon: 'tag'
			});
		const holidayFund = own('Urlaubskasse');
		const groceries = own('Groceries');
		const fuelCard = own('Fuel card');
		const find = (kategorie: string) => book({ betrag: '5', kategorie });
		const found = (categoryId: string) => ({ input: { categoryId } });
		for (const inIt of [english, german]) {
			expect(inIt(() => find('Urlaub'))).toMatchObject(found(household.category('Urlaub')));
			expect(inIt(() => find('Urlaubsk'))).toMatchObject(found(holidayFund));
			expect(inIt(() => find('Supermarkt'))).toMatchObject(found(household.category('Supermarkt')));
			expect(inIt(() => find('Groceries'))).toMatchObject(found(groceries));
		}
		// "Fuel" is the beginning of an own name in German, and the whole name on the screen in English
		expect(german(() => find('Fuel'))).toMatchObject(found(fuelCard));
		expect(english(() => find('Fuel'))).toMatchObject(found(household.category('Tanken')));
	});

	it('payments with the phone', () => {
		createHousehold(test.db);
		expect(english(() => walletAnswer(test.db, { booked: [], waiting: 0 }))).toBe(
			'No new payments.'
		);
		expect(english(() => walletAnswer(test.db, { booked: [], waiting: 2 }))).toBe(
			'2 payments are not booked yet [ungebucht]. Please check them in the app under Transactions.'
		);
		const line = '2026-12-01T10:00:00+01:00;12,50 €;Giro;Bäcker Schmidt';
		const result = receiveWalletPayments(test.db, line, new Date('2026-12-01T10:00:00Z'));
		expect(english(() => walletAnswer(test.db, result))).toBe(
			'€12.50 booked (Bäcker Schmidt · Giro) [gebucht].'
		);
	});

	it('a shortcut that looks for "gebucht" before it deletes its list works in both languages', () => {
		createHousehold(test.db);
		const line = '2026-12-01T10:00:00+01:00;12,50 €;Giro;Kiosk';
		const { booked } = receiveWalletPayments(test.db, line, new Date('2026-12-01T10:00:00Z'));
		expect(booked).toHaveLength(1);
		const twice = [...booked, ...booked];
		for (const inIt of [english, german]) {
			const answer = (result: Parameters<typeof walletAnswer>[1]) =>
				inIt(() => walletAnswer(test.db, result));
			for (const result of [
				{ booked, waiting: 0 },
				{ booked: twice, waiting: 0 },
				{ booked, waiting: 1 },
				{ booked: [], waiting: 1 },
				{ booked: [], waiting: 2 }
			])
				expect(answer(result)).toContain('gebucht');
			// nothing arrived: the list has to stay on the iPhone
			expect(answer({ booked: [], waiting: 0 })).not.toContain('gebucht');
			for (const text of inIt(() => [shortcutTexts.badKey, shortcutTexts.noList]))
				expect(text).not.toContain('gebucht');
		}
	});
});
