// Access keys for iOS Shortcuts ("Kurzbefehle"). Only the SHA-256 hash is stored; the key
// itself is shown exactly once when it is created.
import { createHash, randomBytes } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { apiTokens } from '#lib/db/schema.ts';
import { uuidv7 } from '#lib/ids.ts';

const PREFIX = 'fin_';

function hash(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

export interface ApiTokenInfo {
	id: string;
	name: string;
	createdAt: string;
	lastUsedAt: string | null;
}

export function createApiToken(
	db: Db,
	name: string,
	now: Date = new Date()
): { id: string; token: string } {
	const token = PREFIX + randomBytes(24).toString('base64url');
	const id = uuidv7(now.getTime());
	db.insert(apiTokens)
		.values({ id, name, tokenHash: hash(token), createdAt: now.toISOString() })
		.run();
	return { id, token };
}

export function listApiTokens(db: Db): ApiTokenInfo[] {
	return db
		.select({
			id: apiTokens.id,
			name: apiTokens.name,
			createdAt: apiTokens.createdAt,
			lastUsedAt: apiTokens.lastUsedAt
		})
		.from(apiTokens)
		.orderBy(desc(apiTokens.createdAt))
		.all();
}

export function deleteApiToken(db: Db, id: string): void {
	db.delete(apiTokens).where(eq(apiTokens.id, id)).run();
}

/** Checks an "Authorization: Bearer …" header; returns the key's id or null. */
export function verifyApiToken(
	db: Db,
	authorization: string | null,
	now: Date = new Date()
): string | null {
	const match = /^Bearer\s+(\S+)$/i.exec(authorization ?? '');
	if (!match || !match[1].startsWith(PREFIX)) return null;
	const row = db
		.select()
		.from(apiTokens)
		.where(eq(apiTokens.tokenHash, hash(match[1])))
		.get();
	if (!row) return null;
	db.update(apiTokens).set({ lastUsedAt: now.toISOString() }).where(eq(apiTokens.id, row.id)).run();
	return row.id;
}
