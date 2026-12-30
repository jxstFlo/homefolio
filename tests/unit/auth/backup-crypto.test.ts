import { describe, expect, it } from 'vitest';
import { ENCRYPTED_MAGIC, isEncryptedBackup } from '../../../src/lib/backup-format.ts';
import {
	BackupPasswordError,
	createBackupKey,
	decryptBackup,
	encryptBackup
} from '../../../src/lib/server/backup-crypto.ts';
import {
	backupKeyFor,
	createBackupTicket,
	dropBackupTickets
} from '../../../src/lib/server/backup-ticket.ts';

const content = Buffer.from('SQLite format 3 – Girokonto 1.234,56 €');

// making a key is slow on purpose, and even slower while other tests run
describe('protected backups', { timeout: 30_000 }, () => {
	it('open with the password they were made with, and only with that', async () => {
		const file = encryptBackup(content, await createBackupKey('geheim-Ü1'));
		expect(isEncryptedBackup(file)).toBe(true);
		expect(file.includes('Girokonto')).toBe(false);
		expect((await decryptBackup(file, 'geheim-Ü1')).equals(content)).toBe(true);
		expect((await decryptBackup(file, 'geheim-Ü1'.normalize('NFD'))).equals(content)).toBe(true);
		await expect(decryptBackup(file, 'geheim-ü1')).rejects.toBeInstanceOf(BackupPasswordError);
	});

	it('are different every time, even with the same content and password', async () => {
		const key = await createBackupKey('geheim-123');
		expect(encryptBackup(content, key).equals(encryptBackup(content, key))).toBe(false);
		expect((await createBackupKey('geheim-123')).key.equals(key.key)).toBe(false);
	});

	it('refuse a file that was changed or cut off anywhere', async () => {
		const file = encryptBackup(content, await createBackupKey('geheim-123'));
		const positions = [
			ENCRYPTED_MAGIC.length, // cost
			ENCRYPTED_MAGIC.length + 5, // salt
			ENCRYPTED_MAGIC.length + 25, // nonce
			file.length - 20, // content
			file.length - 1 // tag
		];
		for (const position of positions) {
			const changed = Buffer.from(file);
			changed[position] ^= 1;
			await expect(decryptBackup(changed, 'geheim-123')).rejects.toBeInstanceOf(
				BackupPasswordError
			);
		}
		for (const length of [file.length - 1, ENCRYPTED_MAGIC.length + 2])
			await expect(decryptBackup(file.subarray(0, length), 'geheim-123')).rejects.toBeInstanceOf(
				BackupPasswordError
			);
	});

	it('do not let a forged file ask for gigabytes of memory', async () => {
		const file = encryptBackup(content, await createBackupKey('geheim-123'));
		file[ENCRYPTED_MAGIC.length] = 30;
		await expect(decryptBackup(file, 'geheim-123')).rejects.toBeInstanceOf(BackupPasswordError);
	});

	it('are told apart from older, unprotected ones', () => {
		expect(isEncryptedBackup(Buffer.from('SQLite format 3\0'))).toBe(false);
		expect(isEncryptedBackup(new Uint8Array())).toBe(false);
	});
});

describe('ticket for the download', () => {
	const key = { key: Buffer.alloc(32), salt: Buffer.alloc(16) };

	it('is valid for five minutes and only for the same session', () => {
		const id = createBackupTicket('a', key, 0);
		expect(backupKeyFor('a', id, 299_000)).toBe(key);
		expect(backupKeyFor('a', id, 300_000)).toBeNull();
		expect(backupKeyFor('b', id, 0)).toBeNull();
		expect(backupKeyFor(null, id, 0)).toBeNull();
		expect(backupKeyFor('a', null, 0)).toBeNull();
	});

	it('ends with a new one and when the password is changed', () => {
		const first = createBackupTicket('a', key, 0);
		const second = createBackupTicket('a', key, 0);
		expect(backupKeyFor('a', first, 0)).toBeNull();
		expect(backupKeyFor('a', second, 0)).toBe(key);
		dropBackupTickets();
		expect(backupKeyFor('a', second, 0)).toBeNull();
	});
});
