import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, lt, ne } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { sessions } from '#lib/db/schema.ts';
import { uuidv7 } from '#lib/ids.ts';
import { ACTIVE_LEASE_MS } from './lock.ts';

export const SESSION_COOKIE = 'finanzen_session';
export const SESSION_LIFETIME_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_LIFETIME_MS = SESSION_LIFETIME_DAYS * DAY_MS;
/** The expiry is pushed forward at most once per day to avoid a write on every request. */
const REFRESH_AFTER_MS = DAY_MS;

export interface ActiveSession {
	id: string;
	userId: string;
	expiresAt: Date;
	/** True when the expiry was extended and the cookie should be sent again. */
	refreshed: boolean;
	/** App lock state (see lock.ts). */
	unlockedUntil: string | null;
	unlockedAt: string | null;
}

function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

/** Short, human readable device name derived from the User-Agent header. */
export function deviceLabelFromUserAgent(userAgent: string | null): string | null {
	if (!userAgent) return null;
	const device = /iPhone/.test(userAgent)
		? 'iPhone'
		: /iPad/.test(userAgent)
			? 'iPad'
			: /Android/.test(userAgent)
				? 'Android'
				: /Macintosh|Mac OS X/.test(userAgent)
					? 'Mac'
					: /Windows/.test(userAgent)
						? 'Windows'
						: /Linux/.test(userAgent)
							? 'Linux'
							: null;
	const browser = /Edg\//.test(userAgent)
		? 'Edge'
		: /Firefox\//.test(userAgent)
			? 'Firefox'
			: /Chrome\/|CriOS\//.test(userAgent)
				? 'Chrome'
				: /Safari\//.test(userAgent)
					? 'Safari'
					: null;
	return [device, browser].filter(Boolean).join(' · ') || null;
}

export function createSession(
	db: Db,
	userId: string,
	userAgent: string | null,
	now: Date = new Date()
): { token: string; expiresAt: Date } {
	const token = randomBytes(32).toString('base64url');
	// Signing in counts as unlocking the app (see lock.ts).
	const unlockedUntil = new Date(now.getTime() + ACTIVE_LEASE_MS).toISOString();
	const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
	db.insert(sessions)
		.values({
			id: uuidv7(now.getTime()),
			userId,
			tokenHash: hashToken(token),
			expiresAt: expiresAt.toISOString(),
			deviceLabel: deviceLabelFromUserAgent(userAgent),
			lastSeenAt: now.toISOString(),
			createdAt: now.toISOString(),
			unlockedUntil,
			unlockedAt: now.toISOString()
		})
		.run();
	return { token, expiresAt };
}

/**
 * Checks a cookie token. Valid sessions slide: each day of use moves the expiry
 * to 90 days in the future, so an actively used device is never logged out.
 */
export function validateSession(
	db: Db,
	token: string,
	now: Date = new Date()
): ActiveSession | null {
	const session = db
		.select()
		.from(sessions)
		.where(eq(sessions.tokenHash, hashToken(token)))
		.get();
	if (!session) return null;

	if (new Date(session.expiresAt).getTime() <= now.getTime()) {
		db.delete(sessions).where(eq(sessions.id, session.id)).run();
		return null;
	}

	let expiresAt = new Date(session.expiresAt);
	let refreshed = false;
	if (now.getTime() - new Date(session.lastSeenAt).getTime() >= REFRESH_AFTER_MS) {
		expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
		db.update(sessions)
			.set({ expiresAt: expiresAt.toISOString(), lastSeenAt: now.toISOString() })
			.where(eq(sessions.id, session.id))
			.run();
		refreshed = true;
	}
	return {
		id: session.id,
		userId: session.userId,
		expiresAt,
		refreshed,
		unlockedUntil: session.unlockedUntil,
		unlockedAt: session.unlockedAt
	};
}

export function deleteSession(db: Db, token: string): void {
	db.delete(sessions)
		.where(eq(sessions.tokenHash, hashToken(token)))
		.run();
}

export function deleteExpiredSessions(db: Db, now: Date = new Date()): void {
	db.delete(sessions).where(lt(sessions.expiresAt, now.toISOString())).run();
}

export interface SessionInfo {
	id: string;
	deviceLabel: string | null;
	lastSeenAt: string;
	createdAt: string;
}

export function listSessions(db: Db, userId: string): SessionInfo[] {
	return db
		.select({
			id: sessions.id,
			deviceLabel: sessions.deviceLabel,
			lastSeenAt: sessions.lastSeenAt,
			createdAt: sessions.createdAt
		})
		.from(sessions)
		.where(eq(sessions.userId, userId))
		.orderBy(desc(sessions.lastSeenAt))
		.all();
}

/** Signs a single device out. */
export function deleteSessionById(db: Db, userId: string, sessionId: string): void {
	db.delete(sessions)
		.where(and(eq(sessions.userId, userId), eq(sessions.id, sessionId)))
		.run();
}

/** Signs every device out except the one that is asking. */
export function deleteOtherSessions(db: Db, userId: string, keepSessionId: string): number {
	return db
		.delete(sessions)
		.where(and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId)))
		.run().changes;
}
