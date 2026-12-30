// Passkeys (WebAuthn): sign in with Face ID / Touch ID instead of the password.
// The cryptography is done by @simplewebauthn/server; this module stores credentials and
// one-time challenges. The password stays as a fallback.
import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
	type AuthenticationResponseJSON,
	type AuthenticatorTransport,
	type RegistrationResponseJSON
} from '@simplewebauthn/server';
import { and, desc, eq, inArray, lt } from 'drizzle-orm';
import { ACCOUNT_NAME, APP_NAME } from '#lib/app-name.ts';
import type { Db } from '#lib/db/client.ts';
import { passkeys, users, webauthnChallenges } from '#lib/db/schema.ts';
import { uuidv7 } from '#lib/ids.ts';
import { deviceLabelFromUserAgent } from './sessions.ts';
import { t } from '#lib/i18n/auth/index.ts';

const CHALLENGE_LIFETIME_MS = 5 * 60 * 1000;
/** The login page asks without a sign-in, so the store must not grow without end. */
const MAX_OPEN_CHALLENGES = 200;

export class PasskeyError extends Error {}

/** The relying party is the address the app is opened with (e.g. homefolio.example.com). */
export function relyingParty(origin: string): { id: string; origin: string } {
	return { id: new URL(origin).hostname, origin };
}

function storeChallenge(db: Db, challenge: string, kind: 'register' | 'login', now: Date) {
	db.delete(webauthnChallenges).where(lt(webauthnChallenges.expiresAt, now.toISOString())).run();
	const surplus = db
		.select({ id: webauthnChallenges.id })
		.from(webauthnChallenges)
		.where(eq(webauthnChallenges.kind, kind))
		.orderBy(desc(webauthnChallenges.id))
		.offset(MAX_OPEN_CHALLENGES - 1)
		.limit(1000)
		.all();
	if (surplus.length > 0) {
		const ids = surplus.map((row) => row.id);
		db.delete(webauthnChallenges).where(inArray(webauthnChallenges.id, ids)).run();
	}
	db.insert(webauthnChallenges)
		.values({
			id: uuidv7(now.getTime()),
			challenge,
			kind,
			expiresAt: new Date(now.getTime() + CHALLENGE_LIFETIME_MS).toISOString(),
			createdAt: now.toISOString()
		})
		.run();
}

/** Takes the challenge out of the store – each one can be used exactly once. */
function consumeChallenge(db: Db, challenge: string, kind: 'register' | 'login', now: Date) {
	const row = db
		.select()
		.from(webauthnChallenges)
		.where(and(eq(webauthnChallenges.challenge, challenge), eq(webauthnChallenges.kind, kind)))
		.get();
	if (row) db.delete(webauthnChallenges).where(eq(webauthnChallenges.id, row.id)).run();
	return row !== undefined && row.expiresAt > now.toISOString();
}

/** Reads the challenge the browser signed (base64url inside clientDataJSON). */
function challengeOf(response: { response: { clientDataJSON: string } }): string {
	try {
		const data = JSON.parse(Buffer.from(response.response.clientDataJSON, 'base64url').toString());
		return typeof data.challenge === 'string' ? data.challenge : '';
	} catch {
		return '';
	}
}

export interface PasskeyInfo {
	id: string;
	deviceLabel: string | null;
	createdAt: string;
	lastUsedAt: string | null;
}

export function listPasskeys(db: Db, userId: string): PasskeyInfo[] {
	return db
		.select({
			id: passkeys.id,
			deviceLabel: passkeys.deviceLabel,
			createdAt: passkeys.createdAt,
			lastUsedAt: passkeys.lastUsedAt
		})
		.from(passkeys)
		.where(eq(passkeys.userId, userId))
		.all();
}

export function deletePasskey(db: Db, userId: string, id: string): void {
	db.delete(passkeys)
		.where(and(eq(passkeys.userId, userId), eq(passkeys.id, id)))
		.run();
}

export async function registrationOptions(
	db: Db,
	userId: string,
	origin: string,
	now: Date = new Date()
) {
	const rp = relyingParty(origin);
	const existing = db
		.select({ credentialId: passkeys.credentialId, transports: passkeys.transports })
		.from(passkeys)
		.where(eq(passkeys.userId, userId))
		.all();
	const options = await generateRegistrationOptions({
		rpName: APP_NAME,
		rpID: rp.id,
		userName: ACCOUNT_NAME,
		userDisplayName: APP_NAME,
		userID: new TextEncoder().encode(userId),
		attestationType: 'none',
		excludeCredentials: existing.map((entry) => ({
			id: entry.credentialId,
			transports: entry.transports
				? (JSON.parse(entry.transports) as AuthenticatorTransport[])
				: undefined
		})),
		authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
	});
	storeChallenge(db, options.challenge, 'register', now);
	return options;
}

export async function verifyRegistration(
	db: Db,
	userId: string,
	response: RegistrationResponseJSON,
	origin: string,
	userAgent: string | null,
	now: Date = new Date()
): Promise<void> {
	const challenge = challengeOf(response);
	if (!consumeChallenge(db, challenge, 'register', now)) {
		throw new PasskeyError(t.requestExpired);
	}
	const rp = relyingParty(origin);
	let verification;
	try {
		verification = await verifyRegistrationResponse({
			response,
			expectedChallenge: challenge,
			expectedOrigin: rp.origin,
			expectedRPID: rp.id,
			requireUserVerification: true
		});
	} catch {
		throw new PasskeyError(t.passkeyNotChecked);
	}
	if (!verification.verified || !verification.registrationInfo) {
		throw new PasskeyError(t.passkeyNotChecked);
	}
	const { credential } = verification.registrationInfo;
	db.insert(passkeys)
		.values({
			id: uuidv7(now.getTime()),
			userId,
			credentialId: credential.id,
			publicKey: Buffer.from(credential.publicKey).toString('base64url'),
			counter: credential.counter,
			transports: credential.transports ? JSON.stringify(credential.transports) : null,
			deviceLabel: deviceLabelFromUserAgent(userAgent),
			createdAt: now.toISOString()
		})
		.onConflictDoNothing()
		.run();
}

export async function authenticationOptions(db: Db, origin: string, now: Date = new Date()) {
	const options = await generateAuthenticationOptions({
		rpID: relyingParty(origin).id,
		// discoverable credentials: the device offers the passkey without a user name
		allowCredentials: [],
		userVerification: 'required'
	});
	storeChallenge(db, options.challenge, 'login', now);
	return options;
}

/** Checks a sign-in with a passkey and returns the user it belongs to. */
export async function verifyAuthentication(
	db: Db,
	response: AuthenticationResponseJSON,
	origin: string,
	now: Date = new Date()
): Promise<{ userId: string }> {
	const challenge = challengeOf(response);
	if (!consumeChallenge(db, challenge, 'login', now)) {
		throw new PasskeyError(t.requestExpired);
	}
	const stored = db.select().from(passkeys).where(eq(passkeys.credentialId, response.id)).get();
	if (!stored || !db.select().from(users).where(eq(users.id, stored.userId)).get()) {
		throw new PasskeyError(t.passkeyUnknown);
	}
	const rp = relyingParty(origin);
	let verification;
	try {
		verification = await verifyAuthenticationResponse({
			response,
			expectedChallenge: challenge,
			expectedOrigin: rp.origin,
			expectedRPID: rp.id,
			requireUserVerification: true,
			credential: {
				id: stored.credentialId,
				publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64url')),
				counter: stored.counter,
				transports: stored.transports
					? (JSON.parse(stored.transports) as AuthenticatorTransport[])
					: undefined
			}
		});
	} catch {
		throw new PasskeyError(t.passkeyNotChecked);
	}
	if (!verification.verified) throw new PasskeyError(t.passkeyNotChecked);
	db.update(passkeys)
		.set({ counter: verification.authenticationInfo.newCounter, lastUsedAt: now.toISOString() })
		.where(eq(passkeys.id, stored.id))
		.run();
	return { userId: stored.userId };
}
