import type { Db } from '#lib/db/client.ts';
import { eq } from 'drizzle-orm';
import { users } from '#lib/db/schema.ts';
import { uuidv7 } from '#lib/ids.ts';
import { hashPassword, verifyPassword } from './password.ts';

export class UserAlreadyExistsError extends Error {
	constructor() {
		super('the app is already set up');
	}
}

/** The app has exactly one user. Until it exists, the first-run setup is shown. */
export function hasUser(db: Db): boolean {
	return db.select({ id: users.id }).from(users).limit(1).get() !== undefined;
}

export async function createUser(db: Db, password: string, now: Date = new Date()) {
	const passwordHash = await hashPassword(password);
	return db.transaction((tx) => {
		if (tx.select({ id: users.id }).from(users).limit(1).get()) throw new UserAlreadyExistsError();
		const user = { id: uuidv7(now.getTime()), passwordHash, createdAt: now.toISOString() };
		tx.insert(users).values(user).run();
		return { id: user.id };
	});
}

/** Returns the user id when the password is correct, otherwise null. */
export async function verifyLogin(db: Db, password: string): Promise<{ id: string } | null> {
	const user = db.select().from(users).limit(1).get();
	if (!user) return null;
	return (await verifyPassword(user.passwordHash, password)) ? { id: user.id } : null;
}

/** Changes the password after checking the current one. Returns false if that was wrong. */
export async function changePassword(
	db: Db,
	userId: string,
	currentPassword: string,
	newPassword: string
): Promise<boolean> {
	const user = db.select().from(users).where(eq(users.id, userId)).get();
	if (!user || !(await verifyPassword(user.passwordHash, currentPassword))) return false;
	db.update(users)
		.set({ passwordHash: await hashPassword(newPassword) })
		.where(eq(users.id, userId))
		.run();
	return true;
}
