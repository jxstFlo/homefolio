// Puts a backup back in place when the app itself no longer starts.
// Without a file name it lists the backups; with one it restores it. The app must be stopped.
//
//   docker compose … run --rm app node restore-backup.mjs
//   docker compose … run --rm app node restore-backup.mjs <file>
//
// A backup that was downloaded in the app ("….db.verschluesselt") asks for its password.
//
// Nothing is deleted: the current database is moved to a folder "beiseite-…" next to it.
import { createDecipheriv, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import Database from 'better-sqlite3';

const dataDir = path.resolve(process.env.DATA_DIR ?? './data');
const backupDir = path.resolve(process.env.BACKUP_DIR ?? './backups');
const live = path.join(dataDir, 'finanzen.db');

/** The database and its side files: they belong together and are only ever moved together. */
const SIDE_FILES = ['', '-wal', '-shm', '-journal'];
const REQUIRED_TABLES = ['users', 'settings', '__drizzle_migrations'];

function stop(message) {
	console.error(message);
	process.exit(1);
}

/** Format of protected backups, see src/lib/server/backup-crypto.ts – change both together. */
const MAGIC = Buffer.from('FINANZEN-SICHERUNG VERSCHLUESSELT 1\n', 'latin1');
const HEADER_LENGTH = MAGIC.length + 3 + 16 + 12;

function isProtected(file) {
	const start = Buffer.alloc(MAGIC.length);
	const handle = fs.openSync(file, 'r');
	try {
		fs.readSync(handle, start, 0, start.length, 0);
	} finally {
		fs.closeSync(handle);
	}
	return start.equals(MAGIC);
}

/** Null when the password is wrong or the file is damaged. */
function decrypt(data, password) {
	if (data.length < HEADER_LENGTH + 16) return null;
	const header = data.subarray(0, HEADER_LENGTH);
	const [logN, r, p] = header.subarray(MAGIC.length);
	if (logN < 14 || logN > 18 || r !== 8 || p !== 1) return null;
	const salt = header.subarray(MAGIC.length + 3, MAGIC.length + 19);
	const key = scryptSync(Buffer.from(password.normalize('NFC'), 'utf8'), salt, 32, {
		N: 2 ** logN,
		r,
		p,
		maxmem: 512 * 1024 * 1024
	});
	const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(MAGIC.length + 19), {
		authTagLength: 16
	});
	decipher.setAAD(header);
	decipher.setAuthTag(data.subarray(data.length - 16));
	try {
		return Buffer.concat([
			decipher.update(data.subarray(HEADER_LENGTH, data.length - 16)),
			decipher.final()
		]);
	} catch {
		return null;
	}
}

/** Reads the password without showing it. */
function askPassword() {
	process.stdout.write('Passwort der Sicherung (wird beim Tippen nicht angezeigt): ');
	const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
	const input = createInterface({
		input: process.stdin,
		output: silent,
		terminal: Boolean(process.stdin.isTTY)
	});
	return new Promise((resolve) => {
		let answer = '';
		input.once('line', (line) => {
			answer = line;
			input.close();
		});
		input.once('close', () => {
			process.stdout.write('\n');
			resolve(answer);
		});
	});
}

/** Null when the file is an intact backup of this app, otherwise the reason. */
function problemOf(file) {
	let db;
	try {
		db = new Database(file, { readonly: true, fileMustExist: true });
		if (db.pragma('integrity_check', { simple: true }) !== 'ok') return 'beschädigt';
		const tables = db
			.prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
			.all()
			.map((row) => row.name);
		if (!REQUIRED_TABLES.every((name) => tables.includes(name)))
			return 'keine Sicherung dieser App';
		return null;
	} catch {
		return 'beschädigt oder keine Sicherung dieser App';
	} finally {
		db?.close();
	}
}

/** Who can sign in or receive messages, by the column that identifies them (as in restore.ts). */
const REVOCABLE = [
	['passkeys', 'credential_id'],
	['api_tokens', 'token_hash'],
	['push_subscriptions', 'endpoint']
];

const userId = (db) => db.prepare('SELECT id FROM users LIMIT 1').pluck().get();

function hasTable(db, name) {
	return (
		db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !==
		undefined
	);
}

/**
 * Looks at the current database before it is replaced: `inUse` while the app still has it open,
 * `logins` = the logins that are valid now, or null when the database is missing or unreadable.
 */
function inspectCurrent() {
	if (!fs.existsSync(live)) return { inUse: false, logins: null };
	// SQLite may tidy up the "-wal" file while checking – put it back, it can hold recent bookings
	const walFile = `${live}-wal`;
	const wal = fs.existsSync(walFile) ? fs.readFileSync(walFile) : null;
	let db;
	try {
		db = new Database(live, { fileMustExist: true, timeout: 1000 });
		db.pragma('locking_mode = EXCLUSIVE');
		db.exec('BEGIN EXCLUSIVE; ROLLBACK');
		const valid = REVOCABLE.map(([table, column]) => [
			table,
			new Set(db.prepare(`SELECT ${column} FROM ${table}`).pluck().all())
		]);
		return { inUse: false, logins: { userId: userId(db), valid: new Map(valid) } };
	} catch (error) {
		return { inUse: String(error?.code).startsWith('SQLITE_BUSY'), logins: null };
	} finally {
		db?.close();
		if (wal && !fs.existsSync(walFile)) fs.writeFileSync(walFile, wal);
	}
}

/**
 * An old backup must not let anyone in again who was signed out since: no device stays signed in,
 * and passkeys, access keys and notification devices that were removed stay removed. Returns true
 * when that could not be checked and the backup contains such logins. Notification devices are
 * then all removed: the settings cannot remove another device, but every device can sign up again.
 */
function dropRevokedLogins(restored, logins) {
	const tables = REVOCABLE.filter(([table]) => hasTable(restored, table));
	return restored.transaction(() => {
		restored.exec('DELETE FROM sessions');
		if (hasTable(restored, 'webauthn_challenges')) restored.exec('DELETE FROM webauthn_challenges');
		const comparable = logins !== null && logins.userId === userId(restored);
		let unchecked = false;
		for (const [table, column] of tables) {
			const remove = restored.prepare(`DELETE FROM ${table} WHERE ${column} = ?`);
			for (const key of restored.prepare(`SELECT ${column} FROM ${table}`).pluck().all()) {
				if (!comparable) unchecked = true;
				if (comparable ? !logins.valid.get(table).has(key) : table === 'push_subscriptions') {
					remove.run(key);
				}
			}
		}
		return unchecked;
	})();
}

/**
 * The date in the name counts, as in the app: the date of a file changes when the folder is
 * copied. Files with another name (own copies) are sorted in by their file date.
 */
function dateOf(name, stat) {
	const parts = /-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})\.db(?:\.verschluesselt)?$/.exec(
		name
	);
	if (!parts) return stat.mtimeMs;
	const [year, month, day, hour, minute, second] = parts.slice(1).map(Number);
	return new Date(year, month - 1, day, hour, minute, second).getTime();
}

function backups() {
	if (!fs.existsSync(backupDir)) return [];
	return fs
		.readdirSync(backupDir)
		.filter((name) => /\.db(\.verschluesselt)?$/.test(name))
		.map((name) => ({ name, stat: fs.statSync(path.join(backupDir, name)) }))
		.sort((a, b) => dateOf(b.name, b.stat) - dateOf(a.name, a.stat));
}

const wanted = process.argv[2];

if (!wanted) {
	const list = backups();
	if (list.length === 0) stop('Es sind keine Sicherungen vorhanden.');
	console.log('Vorhandene Sicherungen, die neueste zuerst:\n');
	for (const { name, stat } of list) {
		const size = `${Math.max(1, Math.round(stat.size / 1024)).toLocaleString('de-DE')} KB`;
		const file = path.join(backupDir, name);
		const state = isProtected(file) ? 'mit Passwort geschützt' : (problemOf(file) ?? 'in Ordnung');
		console.log(`  ${name}  ${size.padStart(10)}  ${state}`);
	}
	process.exit(0);
}

// only a plain file name from the backup folder, no path
const source = path.join(backupDir, path.basename(wanted));
if (!fs.existsSync(source)) stop(`Diese Sicherung gibt es nicht: ${path.basename(wanted)}`);
const withPassword = isProtected(source);
const problem = withPassword ? null : problemOf(source);
if (problem) stop(`Diese Sicherung lässt sich nicht einspielen (${problem}). Nimm eine andere.`);
const current = inspectCurrent();
if (current.inUse)
	stop('Die App läuft noch. Halte sie zuerst an und versuche es dann noch einmal.');

let content = null;
if (withPassword) {
	content = decrypt(fs.readFileSync(source), await askPassword());
	if (!content) {
		stop(
			'Es wurde nichts verändert. Das Passwort passt nicht zu dieser Sicherung, oder die Datei ist beschädigt.\n' +
				'Es gilt das App-Passwort von dem Tag, an dem du die Sicherung heruntergeladen hast.'
		);
	}
}

// Copy and check first, swap afterwards: if anything fails, the current state stays in place.
const next = path.join(dataDir, 'einspielen.db');
let uncheckedLogins = false;
try {
	for (const suffix of SIDE_FILES) fs.rmSync(next + suffix, { force: true });
	if (content) fs.writeFileSync(next, content, { mode: 0o600 });
	else fs.copyFileSync(source, next);
	const db = new Database(next);
	uncheckedLogins = dropRevokedLogins(db, current.logins);
	db.close();
	const broken = problemOf(next);
	if (broken) throw new Error(broken);
} catch (error) {
	for (const suffix of SIDE_FILES) fs.rmSync(next + suffix, { force: true });
	stop(`Es wurde nichts verändert. Das Einspielen hat nicht geklappt: ${error.message}`);
}

const present = SIDE_FILES.filter((suffix) => fs.existsSync(live + suffix));
let aside = null;
if (present.length > 0) {
	// "sv-SE" writes 2026-12-24 08:15:30, in the time zone of the server
	const stamp = new Date().toLocaleString('sv-SE').replace(' ', '_').replaceAll(':', '-');
	aside = path.join(dataDir, `beiseite-${stamp}`);
	fs.mkdirSync(aside);
	for (const suffix of present) {
		fs.renameSync(live + suffix, path.join(aside, `finanzen.db${suffix}`));
	}
}
fs.renameSync(next, live);

console.log(`Eingespielt: ${path.basename(source)}`);
if (aside) console.log(`Der bisherige Stand liegt in ${aside}`);
console.log('Starte jetzt die App und melde dich mit dem Passwort an, das zur Sicherung gehört.');
if (uncheckedLogins) {
	console.log(
		'Wichtig: Der bisherige Stand ließ sich nicht vergleichen. Entferne in den Einstellungen Passkeys\n' +
			'und Zugangsschlüssel, die du nicht mehr benutzt, und schalte Mitteilungen neu ein.'
	);
}
