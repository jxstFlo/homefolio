import { t } from '#lib/i18n/auth/index.ts';

export interface RateLimitResult {
	allowed: boolean;
	/** Seconds until the next attempt is allowed (0 when allowed). */
	retryAfterSeconds: number;
}

/**
 * Limits failed login attempts per client. Kept in memory: the app is a single process,
 * and a restart simply clears the counters.
 */
export class LoginRateLimiter {
	private readonly failures = new Map<string, number[]>();

	private readonly maxFailures: number;
	private readonly windowMs: number;

	constructor(maxFailures = 5, windowMs = 15 * 60 * 1000) {
		this.maxFailures = maxFailures;
		this.windowMs = windowMs;
	}

	private recent(key: string, now: number): number[] {
		const recent = (this.failures.get(key) ?? []).filter((time) => now - time < this.windowMs);
		if (recent.length === 0) this.failures.delete(key);
		else this.failures.set(key, recent);
		return recent;
	}

	check(key: string, now: number = Date.now()): RateLimitResult {
		const recent = this.recent(key, now);
		if (recent.length < this.maxFailures) return { allowed: true, retryAfterSeconds: 0 };
		const retryAfterMs = recent[recent.length - this.maxFailures] + this.windowMs - now;
		return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
	}

	recordFailure(key: string, now: number = Date.now()): void {
		this.failures.set(key, [...this.recent(key, now), now]);
	}

	/**
	 * Counts an attempt before its password is checked (the check takes a moment), so that many
	 * attempts at once cannot slip through. After a correct password, call `reset`.
	 */
	attempt(key: string, now: number = Date.now()): RateLimitResult {
		const result = this.check(key, now);
		if (result.allowed) this.recordFailure(key, now);
		return result;
	}

	reset(key: string): void {
		this.failures.delete(key);
	}

	/**
	 * Forgets the failures of all clients. Only for the moment a new password takes effect: attempts
	 * at the old one must not keep out whoever has just set the new one.
	 */
	clear(): void {
		this.failures.clear();
	}
}

export const loginRateLimiter = new LoginRateLimiter();

/** "Zu viele Fehlversuche …" with the remaining time. */
export function tooManyAttempts(result: RateLimitResult): string {
	const minutes = Math.ceil(result.retryAfterSeconds / 60);
	return t.tooManyAttempts(minutes);
}
