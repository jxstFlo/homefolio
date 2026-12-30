import { describe, expect, it } from 'vitest';
import { LoginRateLimiter } from '../../../src/lib/server/auth/rate-limit.ts';

const MINUTE = 60_000;

describe('LoginRateLimiter', () => {
	it('allows up to five failures, then blocks', () => {
		const limiter = new LoginRateLimiter(5, 15 * MINUTE);
		for (let i = 0; i < 5; i++) {
			expect(limiter.check('a', i * 1000).allowed).toBe(true);
			limiter.recordFailure('a', i * 1000);
		}
		const result = limiter.check('a', 5000);
		expect(result.allowed).toBe(false);
		// first failure at 0 s leaves the window after 15 min → 900 s − 5 s = 895 s
		expect(result.retryAfterSeconds).toBe(895);
	});

	it('allows again after the window has passed', () => {
		const limiter = new LoginRateLimiter(2, 10 * MINUTE);
		limiter.recordFailure('a', 0);
		limiter.recordFailure('a', MINUTE);
		expect(limiter.check('a', 9 * MINUTE).allowed).toBe(false);
		expect(limiter.check('a', 10 * MINUTE).allowed).toBe(true);
	});

	it('counts each client separately and can be reset', () => {
		const limiter = new LoginRateLimiter(1, MINUTE);
		limiter.recordFailure('a', 0);
		expect(limiter.check('a', 1).allowed).toBe(false);
		expect(limiter.check('b', 1).allowed).toBe(true);
		limiter.reset('a');
		expect(limiter.check('a', 1).allowed).toBe(true);
	});

	it('counts attempts that are still being checked', () => {
		const limiter = new LoginRateLimiter(5, 15 * MINUTE);
		// 20 guesses at the same moment: only five may reach the (slow) password check
		const allowed = Array.from({ length: 20 }, () => limiter.attempt('a', 0).allowed);
		expect(allowed.filter(Boolean)).toHaveLength(5);
	});

	it('forgets all failures once a new password is set', () => {
		const limiter = new LoginRateLimiter(1, MINUTE);
		limiter.recordFailure('a', 0);
		limiter.recordFailure('b', 0);
		limiter.clear();
		expect(limiter.check('a', 1).allowed).toBe(true);
		expect(limiter.check('b', 1).allowed).toBe(true);
	});
});
