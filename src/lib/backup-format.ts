// Format of a downloaded backup that is protected with the password of the app (browser + server).

/** First bytes of the file – readable, so that everybody who opens it sees what it is. */
export const ENCRYPTED_MAGIC = 'FINANZEN-SICHERUNG VERSCHLUESSELT 1\n';
export const ENCRYPTED_SUFFIX = '.verschluesselt';

export function isEncryptedBackup(start: Uint8Array): boolean {
	return (
		start.length >= ENCRYPTED_MAGIC.length &&
		[...ENCRYPTED_MAGIC].every((char, index) => start[index] === char.charCodeAt(0))
	);
}
