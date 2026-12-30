import { describe, expect, it } from 'vitest';
import { loginSchema, setupSchema } from '../../../src/lib/validation/auth.ts';
import { safeRedirectTarget } from '../../../src/lib/validation/redirect.ts';

describe('setupSchema', () => {
	it('accepts a matching password of at least 8 characters', () => {
		expect(
			setupSchema.safeParse({ password: 'geheim-123', passwordConfirm: 'geheim-123' }).success
		).toBe(true);
	});

	it('rejects short passwords', () => {
		const result = setupSchema.safeParse({ password: 'kurz', passwordConfirm: 'kurz' });
		expect(result.success).toBe(false);
		expect(result.error?.issues[0].path).toEqual(['password']);
	});

	it('rejects different passwords', () => {
		const result = setupSchema.safeParse({ password: 'geheim-123', passwordConfirm: 'geheim-124' });
		expect(result.success).toBe(false);
		expect(result.error?.issues[0].path).toEqual(['passwordConfirm']);
	});

	it('rejects missing values', () => {
		expect(setupSchema.safeParse({ password: null, passwordConfirm: null }).success).toBe(false);
	});
});

describe('loginSchema', () => {
	it('requires a password', () => {
		expect(loginSchema.safeParse({ password: '' }).success).toBe(false);
		expect(loginSchema.safeParse({ password: 'x' }).success).toBe(true);
	});
});

describe('safeRedirectTarget', () => {
	it('keeps paths inside the app', () => {
		expect(safeRedirectTarget('/buchungen?monat=2026-11')).toBe('/buchungen?monat=2026-11');
		expect(safeRedirectTarget('/buchungen?q=Bäcker Müller')).toBe('/buchungen?q=Bäcker Müller');
		expect(safeRedirectTarget('/konten#giro')).toBe('/konten#giro');
	});

	it('falls back to the start page for anything else', () => {
		expect(safeRedirectTarget(null)).toBe('/');
		expect(safeRedirectTarget('')).toBe('/');
		expect(safeRedirectTarget('https://example.org')).toBe('/');
		expect(safeRedirectTarget('//example.org')).toBe('/');
		expect(safeRedirectTarget('/\\example.org')).toBe('/');
		expect(safeRedirectTarget('buchungen')).toBe('/');
		expect(safeRedirectTarget('javascript:alert(1)')).toBe('/');
		// browsers drop tabs and line breaks: "/<tab>/example.org" would become "//example.org"
		expect(safeRedirectTarget('/\t/example.org')).toBe('/');
		expect(safeRedirectTarget('/\n/example.org')).toBe('/');
		expect(safeRedirectTarget('/.//example.org')).toBe('/');
	});
});
