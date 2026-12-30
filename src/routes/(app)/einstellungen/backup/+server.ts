import { error } from '@sveltejs/kit';
import fs from 'node:fs';
import { ENCRYPTED_SUFFIX } from '#lib/backup-format.ts';
import { backupFileName, copyInMemory, createBackup } from '#lib/db/backup.ts';
import type { Sqlite } from '#lib/db/client.ts';
import { encryptBackup } from '#lib/server/backup-crypto.ts';
import { backupKeyFor } from '#lib/server/backup-ticket.ts';
import { getDb } from '#lib/server/db.ts';
import { getEnv } from '#lib/server/env.ts';
import { noteCopyDownloaded } from '#lib/server/services/backup-watch.ts';
import type { RequestHandler } from './$types';
import { t } from '#lib/i18n/backup/index.ts';

/** With a full disk no new file can be written – then the copy comes straight from memory. */
function freshCopy(sqlite: Sqlite): { name: string; bytes: Buffer } {
	try {
		const backup = createBackup(sqlite, getEnv().backupDir, 'manuell');
		return { name: backup.name, bytes: fs.readFileSync(backup.path) };
	} catch (e) {
		console.error('[backup] download without a file on the server:', e);
		return { name: backupFileName('manuell'), bytes: copyInMemory(sqlite) };
	}
}

/** Asked before the download: a link with "download" would save an error page as the file. */
export const HEAD: RequestHandler = ({ url, locals }) =>
	new Response(null, {
		status: backupKeyFor(locals.sessionId, url.searchParams.get('freigabe')) ? 204 : 403,
		headers: { 'Cache-Control': 'no-store' }
	});

/**
 * Creates a fresh backup and sends it as a single file to keep somewhere safe – encrypted with
 * the password that was just typed (action "backupCopy" of the settings page).
 */
export const GET: RequestHandler = ({ url, locals }) => {
	const key = backupKeyFor(locals.sessionId, url.searchParams.get('freigabe'));
	if (!key) error(403, t.requestAgain);
	const db = getDb();
	const copy = freshCopy(db.$client);
	const name = copy.name + ENCRYPTED_SUFFIX;
	const bytes = encryptBackup(copy.bytes, key);
	try {
		noteCopyDownloaded(db);
	} catch (e) {
		console.error('[backup] download could not be noted:', e);
	}
	return new Response(new Uint8Array(bytes), {
		headers: {
			'Content-Type': 'application/octet-stream',
			'Content-Disposition': `attachment; filename="${name}"`,
			'Content-Length': String(bytes.byteLength),
			'Cache-Control': 'no-store'
		}
	});
};
