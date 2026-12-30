import { describe, expect, it } from 'vitest';
import { isUuid, uuidv7 } from '../../src/lib/ids.ts';

describe('uuidv7', () => {
	it('has the UUID v7 layout', () => {
		const id = uuidv7();
		expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		expect(isUuid(id)).toBe(true);
	});

	it('encodes the timestamp in the first 48 bits', () => {
		// 2026-11-14T12:00:00.000Z
		const time = Date.UTC(2026, 10, 14, 12, 0, 0);
		const id = uuidv7(time);
		expect(parseInt(id.replace(/-/g, '').slice(0, 12), 16)).toBe(time);
	});

	it('sorts by creation time', () => {
		const earlier = uuidv7(1_800_000_000_000);
		const later = uuidv7(1_800_000_000_001);
		expect(earlier < later).toBe(true);
	});

	it('is unique', () => {
		const ids = new Set(Array.from({ length: 1000 }, () => uuidv7()));
		expect(ids.size).toBe(1000);
	});
});

describe('isUuid', () => {
	it('rejects other values', () => {
		expect(isUuid('not-a-uuid')).toBe(false);
		expect(isUuid('')).toBe(false);
		expect(isUuid(null)).toBe(false);
		expect(isUuid(42)).toBe(false);
	});
});
