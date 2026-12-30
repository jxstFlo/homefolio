// Between typing the password and tapping "Datei speichern": the key for the download waits in
// memory for a few minutes, only for the session that knew the password. The file itself comes
// from an ordinary link, because that is the download iPhones handle best.
import { randomUUID } from 'node:crypto';
import type { BackupKey } from './backup-crypto.ts';

const LIFETIME_MS = 5 * 60 * 1000;

interface Ticket {
	id: string;
	key: BackupKey;
	expiresAt: number;
}

/** One per session; a new one replaces the old one. */
const tickets = new Map<string, Ticket>();

export function createBackupTicket(sessionId: string, key: BackupKey, now = Date.now()): string {
	for (const [session, ticket] of tickets) if (ticket.expiresAt <= now) tickets.delete(session);
	const id = randomUUID();
	tickets.set(sessionId, { id, key, expiresAt: now + LIFETIME_MS });
	return id;
}

/** The key, as long as the ticket is valid – a second tap on the link works, too. */
export function backupKeyFor(
	sessionId: string | null,
	id: string | null,
	now = Date.now()
): BackupKey | null {
	const ticket = sessionId ? tickets.get(sessionId) : undefined;
	return ticket && ticket.id === id && ticket.expiresAt > now ? ticket.key : null;
}

/** After changing the password no file with the old one may be made. */
export function dropBackupTickets(): void {
	tickets.clear();
}
