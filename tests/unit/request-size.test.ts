import { describe, expect, it } from 'vitest';
import { bodyLimitError, MAX_BODY_BYTES } from '../../src/lib/server/request-size.ts';

const check = (path: string, headers: Record<string, string>, loggedIn = false, method = 'POST') =>
	bodyLimitError(
		{
			request: new Request(`https://f.example${path}`, { method, headers }),
			url: new URL(`https://f.example${path}`)
		},
		loggedIn
	);
const size = (bytes: number) => ({ 'content-length': String(bytes) });

describe('bodyLimitError', () => {
	it('lets normal requests through', () => {
		expect(check('/login', size(200))).toBeNull();
		expect(check('/api/transactions', size(MAX_BODY_BYTES), true)).toBeNull();
		expect(check('/', {}, false, 'GET')).toBeNull();
		expect(check('/api/sperre/pause', {}, true)).toBeNull();
	});

	it('refuses large bodies', () => {
		expect(check('/login', size(MAX_BODY_BYTES + 1))).toBe(413);
		expect(check('/buchungen/neu', size(MAX_BODY_BYTES + 1), true)).toBe(413);
	});

	it('allows a large backup only when signed in', () => {
		const large = size(200 * 1024 * 1024);
		expect(check('/einstellungen?/restore', large, true)).toBeNull();
		expect(check('/einstellungen?/restore', large)).toBe(413);
		expect(check('/einstellungen?/password', large, true)).toBe(413);
	});

	it('asks for a length before login, except for shortcuts (they check their key first)', () => {
		const chunked = { 'transfer-encoding': 'chunked' };
		expect(check('/login', chunked)).toBe(411);
		expect(check('/api/kurzbefehl/buchung', chunked)).toBeNull();
		expect(check('/buchungen/neu', chunked, true)).toBeNull();
	});
});
