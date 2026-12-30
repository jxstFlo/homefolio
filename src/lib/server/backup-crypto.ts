// Protects a downloaded backup with the password of the app: scrypt makes a key from the
// password, AES-256-GCM encrypts the file and notices every change to it. Only what node:crypto
// brings along, so that a file can still be opened in many years.
//
// File: magic line | log2(N), r, p (1 byte each) | salt (16) | nonce (12) | content | tag (16).
// scripts/restore-backup.mjs reads the same format on its own – change both together.
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { ENCRYPTED_MAGIC, isEncryptedBackup } from '#lib/backup-format.ts';
import { t } from '#lib/i18n/backup/index.ts';

const MAGIC = Buffer.from(ENCRYPTED_MAGIC, 'latin1');
const SALT_LENGTH = 16;
const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = MAGIC.length + 3 + SALT_LENGTH + NONCE_LENGTH;

/** Every guess costs 128 MB of memory and a noticeable moment. */
const COST = { logN: 17, r: 8, p: 1 };

export class BackupPasswordError extends Error {
	constructor() {
		super(t.wrongPassword);
	}
}

/** The key for one download. Never stored on disk, and not the password itself. */
export interface BackupKey {
	key: Buffer;
	salt: Buffer;
}

function deriveKey(password: string, salt: Buffer, cost = COST): Promise<Buffer> {
	const options = { N: 2 ** cost.logN, r: cost.r, p: cost.p, maxmem: 512 * 1024 * 1024 };
	// "ü" can be typed as one or as two characters, depending on the keyboard
	const secret = Buffer.from(password.normalize('NFC'), 'utf8');
	return new Promise((resolve, reject) =>
		scrypt(secret, salt, 32, options, (error, key) => (error ? reject(error) : resolve(key)))
	);
}

export async function createBackupKey(password: string): Promise<BackupKey> {
	const salt = randomBytes(SALT_LENGTH);
	return { key: await deriveKey(password, salt), salt };
}

export function encryptBackup(content: Uint8Array, { key, salt }: BackupKey): Buffer {
	const nonce = randomBytes(NONCE_LENGTH);
	const cost = Buffer.from([COST.logN, COST.r, COST.p]);
	const header = Buffer.concat([MAGIC, cost, salt, nonce]);
	const cipher = createCipheriv('aes-256-gcm', key, nonce);
	cipher.setAAD(header);
	return Buffer.concat([header, cipher.update(content), cipher.final(), cipher.getAuthTag()]);
}

/** Throws a BackupPasswordError for a wrong password and for a damaged file. */
export async function decryptBackup(file: Uint8Array, password: string): Promise<Buffer> {
	const data = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
	if (!isEncryptedBackup(data) || data.length < HEADER_LENGTH + TAG_LENGTH)
		throw new BackupPasswordError();
	const header = data.subarray(0, HEADER_LENGTH);
	const [logN, r, p] = header.subarray(MAGIC.length);
	// a forged file must not be able to ask for any amount of memory
	if (logN < 14 || logN > 18 || r !== 8 || p !== 1) throw new BackupPasswordError();
	const saltStart = MAGIC.length + 3;
	const salt = header.subarray(saltStart, saltStart + SALT_LENGTH);
	const key = await deriveKey(password, salt, { logN, r, p });
	const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(saltStart + SALT_LENGTH), {
		authTagLength: TAG_LENGTH
	});
	decipher.setAAD(header);
	decipher.setAuthTag(data.subarray(data.length - TAG_LENGTH));
	try {
		return Buffer.concat([
			decipher.update(data.subarray(HEADER_LENGTH, data.length - TAG_LENGTH)),
			decipher.final()
		]);
	} catch {
		throw new BackupPasswordError();
	}
}
