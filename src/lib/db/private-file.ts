import fs from 'node:fs';

/**
 * Only the app itself (and root) may read the file: it holds all financial data. A folder
 * that knows no permissions (e.g. a network share) must not keep the app from working.
 */
export function makePrivate(file: string): void {
	try {
		if ((fs.statSync(file).mode & 0o777) !== 0o600) fs.chmodSync(file, 0o600);
	} catch {
		// missing file or no permissions here: nothing to protect
	}
}
