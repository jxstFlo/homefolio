import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lockDelayMs } from '../../../src/lib/app-lock.ts';
import {
	ACTIVE_LEASE_MS,
	allowedWhileLocked,
	extendedLease,
	isDocumentLoad,
	isFreshStart,
	isUnlocked,
	lockSession,
	pausedUntil,
	unlockSession
} from '../../../src/lib/server/auth/lock.ts';
import { createSession, validateSession } from '../../../src/lib/server/auth/sessions.ts';
import { createUser } from '../../../src/lib/server/auth/users.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

const T0 = new Date('2026-12-02T10:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);
const iso = (ms: number) => at(ms).toISOString();
const MIN = 60_000;

describe('lock delay setting', () => {
	it('maps the setting to milliseconds', () => {
		expect(lockDelayMs('sofort')).toBe(0);
		expect(lockDelayMs('1')).toBe(60_000);
		expect(lockDelayMs('5')).toBe(300_000);
		expect(lockDelayMs('aus')).toBeNull();
	});
});

describe('opening a page', () => {
	const load = (headers: Record<string, string>, method = 'GET') =>
		isDocumentLoad({ method, headers: new Headers(headers) });

	it('is recognised directly and through the service worker', () => {
		expect(load({ 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' })).toBe(true);
		// what the server gets once the service worker passes the page load on
		expect(load({ 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'empty' })).toBe(true);
		// an old browser without these headers
		expect(load({ accept: 'text/html,application/xhtml+xml' })).toBe(true);
	});

	it('is not a request of the running app', () => {
		expect(load({ 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' })).toBe(false);
		expect(load({ 'sec-fetch-mode': 'same-origin', accept: 'text/html' })).toBe(false);
		expect(load({ 'sec-fetch-mode': 'navigate' }, 'POST')).toBe(false);
		expect(load({ accept: 'application/json' })).toBe(false);
	});
});

describe('lock state of a session', () => {
	it('is unlocked only while unlocked_until lies in the future', () => {
		const session = { unlockedUntil: iso(5 * MIN), unlockedAt: iso(0) };
		expect(isUnlocked(session, at(0))).toBe(true);
		expect(isUnlocked(session, at(5 * MIN - 1))).toBe(true);
		expect(isUnlocked(session, at(5 * MIN))).toBe(false);
		expect(isUnlocked({ unlockedUntil: null, unlockedAt: null }, at(0))).toBe(false);
	});

	it('a full page load counts as opening the app, except right after unlocking', () => {
		const session = { unlockedUntil: iso(10 * MIN), unlockedAt: iso(0) };
		expect(isFreshStart(session, at(5_000))).toBe(false); // back from the lock screen
		expect(isFreshStart(session, at(20_000))).toBe(false);
		expect(isFreshStart(session, at(20_001))).toBe(true); // later reload / cold start
		expect(isFreshStart({ unlockedUntil: iso(MIN), unlockedAt: null }, at(0))).toBe(true);
	});

	it('extends the lease while the app is used, once less than half is left', () => {
		const session = { unlockedUntil: iso(10 * MIN), unlockedAt: iso(0) };
		expect(extendedLease(session, at(4 * MIN))).toBeNull(); // 6 min left: nothing to write
		// 4 min left → 10 min from now
		expect(extendedLease(session, at(6 * MIN))).toBe(iso(16 * MIN));
		// already locked: stays locked
		expect(extendedLease(session, at(10 * MIN))).toBeNull();
	});

	it('going to the background shortens the lease to the chosen time, never lengthens it', () => {
		const session = { unlockedUntil: iso(10 * MIN), unlockedAt: iso(0) };
		expect(pausedUntil(session, 0, at(MIN))).toBe(iso(MIN)); // "Sofort": locked now
		expect(pausedUntil(session, MIN, at(MIN))).toBe(iso(2 * MIN)); // "Nach 1 Minute"
		expect(pausedUntil(session, 5 * MIN, at(MIN))).toBe(iso(6 * MIN)); // "Nach 5 Minuten"
		// only 2 minutes left: 5 minutes in the background do not add time
		expect(pausedUntil(session, 5 * MIN, at(8 * MIN))).toBe(iso(10 * MIN));
		expect(pausedUntil({ unlockedUntil: null, unlockedAt: null }, MIN, at(0))).toBeNull();
	});
});

describe('paths while locked', () => {
	it('lets through only the lock screen, sign-in/out and the shortcut API', () => {
		for (const path of [
			'/sperre',
			'/sperre/passkey',
			'/sperre/passkey/optionen',
			'/api/sperre/pause',
			'/api/sperre/fortsetzen',
			'/login',
			'/login/passkey',
			'/logout',
			'/api/kurzbefehl/buchung',
			'/healthz'
		]) {
			expect(allowedWhileLocked(path), path).toBe(true);
		}
		for (const path of [
			'/',
			'/buchungen',
			'/sperre/buchung', // only from the offline cache, never from the server while locked
			'/konten/123',
			'/api/payees',
			'/api/outbox',
			'/einstellungen/export',
			'/sperrex',
			'/loginx'
		]) {
			expect(allowedWhileLocked(path), path).toBe(false);
		}
	});
});

describe('lock state in the database', () => {
	let test: TestDb;
	beforeEach(() => {
		test = createTestDb();
	});
	afterEach(() => test.cleanup());

	it('signing in unlocks, locking and unlocking change only this session', async () => {
		const user = await createUser(test.db, 'geheim-123');
		const a = createSession(test.db, user.id, null, T0);
		const b = createSession(test.db, user.id, null, T0);
		const sessionA = validateSession(test.db, a.token, at(MIN))!;
		expect(sessionA.unlockedUntil).toBe(new Date(T0.getTime() + ACTIVE_LEASE_MS).toISOString());
		expect(isUnlocked(sessionA, at(MIN))).toBe(true);

		lockSession(test.db, sessionA.id);
		expect(isUnlocked(validateSession(test.db, a.token, at(MIN))!, at(MIN))).toBe(false);
		expect(isUnlocked(validateSession(test.db, b.token, at(MIN))!, at(MIN))).toBe(true);

		unlockSession(test.db, sessionA.id, at(2 * MIN));
		const unlocked = validateSession(test.db, a.token, at(2 * MIN))!;
		expect(unlocked.unlockedAt).toBe(iso(2 * MIN));
		expect(unlocked.unlockedUntil).toBe(iso(2 * MIN + ACTIVE_LEASE_MS));
	});
});
