import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessions, users } from '../../../src/lib/db/schema.ts';
import { isUuid } from '../../../src/lib/ids.ts';
import {
	createSession,
	deleteExpiredSessions,
	deleteSession,
	deviceLabelFromUserAgent,
	validateSession
} from '../../../src/lib/server/auth/sessions.ts';
import {
	createUser,
	hasUser,
	UserAlreadyExistsError,
	verifyLogin
} from '../../../src/lib/server/auth/users.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

const DAY = 24 * 60 * 60 * 1000;
const IPHONE =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

let test: TestDb;
beforeEach(() => {
	test = createTestDb();
});
afterEach(() => test.cleanup());

describe('users', () => {
	it('starts without a user', () => {
		expect(hasUser(test.db)).toBe(false);
		expect(test.db.select().from(users).all()).toEqual([]);
	});

	it('creates the single user with an argon2id hash', async () => {
		const user = await createUser(test.db, 'geheim-123');
		expect(isUuid(user.id)).toBe(true);
		expect(hasUser(test.db)).toBe(true);
		const row = test.db.select().from(users).get();
		expect(row?.passwordHash.startsWith('$argon2id$')).toBe(true);
		expect(row?.passwordHash).not.toContain('geheim-123');
	});

	it('refuses to create a second user', async () => {
		await createUser(test.db, 'geheim-123');
		await expect(createUser(test.db, 'anderes-passwort')).rejects.toBeInstanceOf(
			UserAlreadyExistsError
		);
		expect(test.db.select().from(users).all()).toHaveLength(1);
	});

	it('verifies the password', async () => {
		const user = await createUser(test.db, 'geheim-123');
		expect(await verifyLogin(test.db, 'geheim-123')).toEqual({ id: user.id });
		expect(await verifyLogin(test.db, 'falsch')).toBeNull();
	});

	it('rejects logins before setup', async () => {
		expect(await verifyLogin(test.db, 'egal')).toBeNull();
	});
});

describe('sessions', () => {
	const start = new Date('2026-11-14T10:00:00.000Z');

	async function login() {
		const user = await createUser(test.db, 'geheim-123');
		return { user, ...createSession(test.db, user.id, IPHONE, start) };
	}

	it('creates a session that is valid for 90 days', async () => {
		const { token, expiresAt, user } = await login();
		expect(expiresAt.toISOString()).toBe('2027-02-12T10:00:00.000Z');
		const session = validateSession(test.db, token, start);
		expect(session?.userId).toBe(user.id);
		expect(session?.refreshed).toBe(false);
	});

	it('stores only a hash of the token', async () => {
		const { token } = await login();
		const row = test.db.select().from(sessions).get();
		expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
		expect(row?.tokenHash).not.toBe(token);
		expect(row?.deviceLabel).toBe('iPhone · Safari');
	});

	it('rejects unknown tokens', async () => {
		await login();
		expect(validateSession(test.db, 'unbekannt', start)).toBeNull();
	});

	it('slides: using the app after a day extends the session to 90 days from then', async () => {
		const { token } = await login();
		const later = new Date(start.getTime() + 30 * DAY);
		const session = validateSession(test.db, token, later);
		expect(session?.refreshed).toBe(true);
		// 14.11.2026 + 30 days + 90 days = 14.03.2027
		expect(session?.expiresAt.toISOString()).toBe('2027-03-14T10:00:00.000Z');
		// still valid on a day that would have been after the original expiry
		expect(validateSession(test.db, token, new Date(start.getTime() + 100 * DAY))).not.toBeNull();
	});

	it('does not write on every request within the same day', async () => {
		const { token } = await login();
		const session = validateSession(test.db, token, new Date(start.getTime() + 60 * 60 * 1000));
		expect(session?.refreshed).toBe(false);
		expect(session?.expiresAt.toISOString()).toBe('2027-02-12T10:00:00.000Z');
	});

	it('expires after 90 days without use and removes the session', async () => {
		const { token } = await login();
		expect(validateSession(test.db, token, new Date(start.getTime() + 90 * DAY))).toBeNull();
		expect(test.db.select().from(sessions).all()).toHaveLength(0);
	});

	it('logs out by deleting the session', async () => {
		const { token } = await login();
		deleteSession(test.db, token);
		expect(validateSession(test.db, token, start)).toBeNull();
	});

	it('cleans up expired sessions', async () => {
		const { user } = await login();
		createSession(test.db, user.id, null, new Date(start.getTime() + 50 * DAY));
		deleteExpiredSessions(test.db, new Date(start.getTime() + 91 * DAY));
		expect(test.db.select().from(sessions).all()).toHaveLength(1);
	});
});

describe('deviceLabelFromUserAgent', () => {
	it('recognises common devices', () => {
		expect(deviceLabelFromUserAgent(IPHONE)).toBe('iPhone · Safari');
		expect(
			deviceLabelFromUserAgent(
				'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
			)
		).toBe('Mac · Chrome');
		expect(deviceLabelFromUserAgent('curl/8.0')).toBeNull();
		expect(deviceLabelFromUserAgent(null)).toBeNull();
	});
});
