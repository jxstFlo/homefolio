import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cents } from '../../../src/lib/money/index.ts';
import { createUser } from '../../../src/lib/server/auth/users.ts';
import {
	createApiToken,
	deleteApiToken,
	listApiTokens,
	verifyApiToken
} from '../../../src/lib/server/services/api-tokens.ts';
import { createBudget } from '../../../src/lib/server/services/budgets.ts';
import { exportAllJson } from '../../../src/lib/server/services/data-export.ts';
import {
	budgetNotifications,
	runNotifications,
	savePushSubscription,
	vapidKeys
} from '../../../src/lib/server/services/notifications.ts';
import { createTransaction } from '../../../src/lib/server/services/transactions.ts';
import { shortcutBooking } from '../../../src/lib/server/shortcut-booking.ts';
import { createHousehold } from '../../fixtures/data.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
beforeEach(() => {
	test = createTestDb();
});
afterEach(() => test.cleanup());

describe('access keys for Shortcuts', () => {
	it('are shown once, stored only as hash and can be revoked', () => {
		const { id, token } = createApiToken(test.db, 'iPhone');
		expect(token).toMatch(/^fin_[A-Za-z0-9_-]{32}$/);
		expect(JSON.stringify(test.db.$client.prepare('SELECT * FROM api_tokens').all())).not.toContain(
			token
		);
		expect(verifyApiToken(test.db, `Bearer ${token}`)).toBe(id);
		expect(listApiTokens(test.db)[0].lastUsedAt).not.toBeNull();
		expect(verifyApiToken(test.db, 'Bearer fin_wrong')).toBeNull();
		expect(verifyApiToken(test.db, token)).toBeNull();
		deleteApiToken(test.db, id);
		expect(verifyApiToken(test.db, `Bearer ${token}`)).toBeNull();
	});
});

describe('booking from a Shortcut', () => {
	it('understands German amounts and category names', () => {
		const household = createHousehold(test.db);
		const result = shortcutBooking(
			test.db,
			{ betrag: '12,50 €', kategorie: 'lebensmittel', empfaenger: 'Bäcker' },
			'2026-12-01'
		);
		expect(result).toEqual({
			ok: true,
			input: expect.objectContaining({
				type: 'expense',
				accountId: household.giro,
				amountCents: 1250,
				categoryId: household.category('Lebensmittel'),
				payee: 'Bäcker',
				date: '2026-12-01'
			})
		});
	});

	it('accepts a number from the Shortcut, an account by name and income', () => {
		const household = createHousehold(test.db);
		const result = shortcutBooking(test.db, {
			betrag: 3.5,
			konto: 'Bargeld',
			art: 'einnahme',
			kategorie: 'Gehalt'
		});
		expect(result.ok && result.input).toMatchObject({
			type: 'income',
			amountCents: 350,
			accountId: household.cash,
			categoryId: household.category('Gehalt')
		});
	});

	it('explains what is wrong', () => {
		createHousehold(test.db);
		expect(shortcutBooking(test.db, {})).toEqual({
			ok: false,
			error: expect.stringContaining('Betrag')
		});
		expect(shortcutBooking(test.db, { betrag: 'viel' })).toMatchObject({ ok: false });
		expect(shortcutBooking(test.db, { betrag: '0' })).toMatchObject({ ok: false });
		expect(shortcutBooking(test.db, { betrag: '5', kategorie: 'Gibtsnicht' })).toEqual({
			ok: false,
			error: 'Kategorie „Gibtsnicht“ gibt es nicht.'
		});
		expect(shortcutBooking(test.db, { betrag: '5', konto: 'Schweizer Konto' })).toMatchObject({
			ok: false
		});
	});
});

describe('push notifications', () => {
	async function setup() {
		const household = createHousehold(test.db);
		await createUser(test.db, 'test-passwort-123');
		createBudget(
			test.db,
			{
				categoryId: household.category('Lebensmittel'),
				amountCents: cents(10_000),
				rollover: false
			},
			'2026-12'
		);
		return household;
	}

	function spend(household: Awaited<ReturnType<typeof setup>>, amount: number, date: string) {
		createTransaction(test.db, {
			type: 'expense',
			accountId: household.giro,
			date,
			amountCents: cents(amount),
			categoryId: household.category('Lebensmittel')
		});
	}

	it('warns at 80 % and again when the budget is exceeded – each only once', async () => {
		const household = await setup();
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
		const sent: string[] = [];
		const fetchImpl = async (url: string) => {
			sent.push(url);
			return { status: 201 };
		};
		const run = () =>
			runNotifications(test.db, '2026-12-10', {
				origin: 'https://finanzen.example',
				fetchImpl,
				includeRecurring: false
			});

		spend(household, 7_000, '2026-12-05');
		expect(await run()).toBe('Nichts Neues.');
		expect(sent).toHaveLength(0);

		spend(household, 1_500, '2026-12-06'); // 85 € of 100 €
		expect(budgetNotifications(test.db, '2026-12-10')[0]).toMatchObject({
			title: 'Budget „Lebensmittel“ fast aufgebraucht',
			body: expect.stringMatching(/^Noch 15,00\s€ übrig \(85,00\s%\)\.$/)
		});
		await run();
		await run();
		expect(sent).toHaveLength(1);

		// 99,99 €: 1 cent is left
		spend(household, 1_499, '2026-12-06');
		expect(budgetNotifications(test.db, '2026-12-10')[0]).toMatchObject({
			title: 'Budget „Lebensmittel“ fast aufgebraucht',
			body: expect.stringMatching(/^Noch 0,01\s€ übrig \(99,99\s%\)\.$/)
		});
		spend(household, 1, '2026-12-06'); // exactly 100 €
		expect(budgetNotifications(test.db, '2026-12-10')[0].title).toBe(
			'Budget „Lebensmittel“ aufgebraucht'
		);
		spend(household, 500, '2026-12-07'); // 105 €
		expect(budgetNotifications(test.db, '2026-12-10')[0].title).toBe(
			'Budget „Lebensmittel“ überschritten'
		);
		await run();
		expect(sent).toHaveLength(2);
	});

	it('removes devices that unsubscribed and sends nothing without devices', async () => {
		const household = await setup();
		spend(household, 9_000, '2026-12-05');
		expect(
			await runNotifications(test.db, '2026-12-10', { origin: 'https://f.example' })
		).toContain('Kein Gerät');
		savePushSubscription(
			test.db,
			{
				endpoint: 'https://push.example/gone',
				p256dh:
					'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
				auth: 'BTBZMqHH6r4Tts7J_aSIgg'
			},
			null
		);
		await runNotifications(test.db, '2026-12-10', {
			origin: 'https://f.example',
			fetchImpl: async () => ({ status: 410 })
		});
		expect(test.db.$client.prepare('SELECT * FROM push_subscriptions').all()).toHaveLength(0);
	});

	it('keeps the server key and device data out of the JSON export', () => {
		vapidKeys(test.db);
		createApiToken(test.db, 'iPhone');
		const data = JSON.parse(exportAllJson(test.db, 'test'));
		expect(data.tables.api_tokens).toBeUndefined();
		expect(data.tables.push_subscriptions).toBeUndefined();
		expect(JSON.stringify(data.tables.settings)).not.toContain('vapid');
	});
});
