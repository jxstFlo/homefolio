import { describe, expect, it } from 'vitest';
import {
	PULL_MAX,
	PULL_THRESHOLD,
	pullDistance,
	pullProgress,
	settleWithin
} from '../../src/lib/ui/pull-to-refresh.ts';

describe('pull distance', () => {
	it('follows the finger with growing resistance and never passes the maximum', () => {
		expect(pullDistance(-20)).toBe(0);
		expect(pullDistance(0)).toBe(0);
		// 120 × (1 − e^(−80/160)) = 120 × 0.3935 = 47.2
		expect(pullDistance(80)).toBeCloseTo(47.22, 1);
		// 120 × (1 − e^(−150/160)) = 120 × 0.6084 = 73.0 → enough to refresh
		expect(pullDistance(150)).toBeCloseTo(73.01, 1);
		expect(pullDistance(150)).toBeGreaterThanOrEqual(PULL_THRESHOLD);
		expect(pullDistance(140)).toBeLessThan(PULL_THRESHOLD);
		expect(pullDistance(5000)).toBeLessThanOrEqual(PULL_MAX);
	});

	it('progress goes from 0 to 1 at the threshold', () => {
		expect(pullProgress(0)).toBe(0);
		expect(pullProgress(36)).toBe(0.5);
		expect(pullProgress(PULL_THRESHOLD)).toBe(1);
		expect(pullProgress(200)).toBe(1);
	});
});

describe('loading always ends', () => {
	it('reports done, failed and timeout – never throws', async () => {
		expect(await settleWithin(() => Promise.resolve('ok'), 50)).toBe('done');
		expect(await settleWithin(() => Promise.reject(new Error('offline')), 50)).toBe('failed');
		expect(await settleWithin(() => new Promise(() => {}), 30)).toBe('timeout');
	});
});
