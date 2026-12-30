import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { webauthnChallenges } from '../../../src/lib/db/schema.ts';
import {
	authenticationOptions,
	registrationOptions
} from '../../../src/lib/server/auth/passkeys.ts';
import { createUser } from '../../../src/lib/server/auth/users.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

const ORIGIN = 'https://homefolio.example.com';

let test: TestDb;
beforeEach(() => {
	test = createTestDb();
});
afterEach(() => test.cleanup());

const stored = () => test.db.select().from(webauthnChallenges).all();

describe('open Face ID requests', () => {
	it('stay limited, however often the login page asks for one', async () => {
		const user = await createUser(test.db, 'geheim-123');
		const start = Date.parse('2026-12-24T10:00:00Z');
		const registration = await registrationOptions(test.db, user.id, ORIGIN, new Date(start));
		let last = '';
		for (let i = 1; i <= 230; i++) {
			last = (await authenticationOptions(test.db, ORIGIN, new Date(start + i))).challenge;
		}
		const logins = stored().filter((row) => row.kind === 'login');
		expect(logins).toHaveLength(200);
		// the newest one counts, and setting up Face ID in the settings is not disturbed
		expect(logins.map((row) => row.challenge)).toContain(last);
		expect(stored().map((row) => row.challenge)).toContain(registration.challenge);
	});

	it('are removed after five minutes', async () => {
		await authenticationOptions(test.db, ORIGIN, new Date('2026-12-24T10:00:00Z'));
		await authenticationOptions(test.db, ORIGIN, new Date('2026-12-24T10:06:00Z'));
		expect(stored()).toHaveLength(1);
	});
});
