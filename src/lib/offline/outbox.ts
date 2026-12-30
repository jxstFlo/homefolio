import { t } from '#lib/i18n/bookings/index.ts';

// Offline queue ("outbox"): bookings entered without a connection wait in the browser's
// IndexedDB and are sent to the server as soon as it is reachable again. Every entry carries
// a client-generated UUID v7, and the server ignores ids it already knows – so retrying is safe.

export interface OutboxEntry {
	id: string;
	type: 'expense' | 'income' | 'transfer';
	accountId: string;
	toAccountId: string | null;
	date: string;
	amountCents: number;
	categoryId: string | null;
	payee: string | null;
	note: string | null;
	tags: string[];
	/** Shown in the list of waiting bookings. */
	label: string;
	queuedAt: string;
	/** Set when the server refused the booking; it then needs the user's attention. */
	error?: string;
}

const DB_NAME = 'finanzen';
const STORE = 'outbox';
export const OUTBOX_EVENT = 'finanzen:outbox';

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

async function run<T>(
	mode: IDBTransactionMode,
	action: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
	const db = await open();
	try {
		return await new Promise<T>((resolve, reject) => {
			const request = action(db.transaction(STORE, mode).objectStore(STORE));
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
	} finally {
		db.close();
	}
}

const changed = () => window.dispatchEvent(new CustomEvent(OUTBOX_EVENT));

export async function enqueue(entry: OutboxEntry): Promise<void> {
	await run('readwrite', (store) => store.put(entry));
	changed();
}

export async function listOutbox(): Promise<OutboxEntry[]> {
	const entries = await run<OutboxEntry[]>('readonly', (store) => store.getAll());
	return entries.sort((a, b) => (a.queuedAt < b.queuedAt ? -1 : 1));
}

export async function removeFromOutbox(id: string): Promise<void> {
	await run('readwrite', (store) => store.delete(id));
	changed();
}

export interface FlushResult {
	sent: number;
	failed: number;
	/** True when the server could not be reached (or asked for a login) – try again later. */
	stopped: boolean;
}

/** Sends all waiting bookings. Entries the server refuses stay in the list with the reason. */
export async function flushOutbox(fetchFn: typeof fetch = fetch): Promise<FlushResult> {
	const result: FlushResult = { sent: 0, failed: 0, stopped: false };
	for (const entry of await listOutbox()) {
		if (entry.error) continue;
		let response: Response;
		try {
			response = await fetchFn('/api/transactions', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					id: entry.id,
					type: entry.type,
					accountId: entry.accountId,
					toAccountId: entry.toAccountId,
					date: entry.date,
					amountCents: entry.amountCents,
					categoryId: entry.categoryId,
					payee: entry.payee,
					note: entry.note,
					tags: entry.tags,
					source: 'offline'
				})
			});
		} catch {
			result.stopped = true;
			break;
		}
		if (response.ok) {
			await run('readwrite', (store) => store.delete(entry.id));
			result.sent++;
		} else if (response.status === 400) {
			const body = (await response.json().catch(() => null)) as {
				errors?: Record<string, string>;
			} | null;
			const reason = Object.values(body?.errors ?? {})[0] ?? t.refused;
			await run('readwrite', (store) => store.put({ ...entry, error: reason }));
			result.failed++;
		} else {
			// 401 (login needed), 5xx: keep everything and try again later
			result.stopped = true;
			break;
		}
	}
	if (result.sent > 0 || result.failed > 0) changed();
	return result;
}
