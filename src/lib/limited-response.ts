import { t } from '#lib/i18n/prices/index.ts';

/** Far above the largest file the app loads (ECB history and iShares product list: a few MB). */
const MAX_BYTES = 32 * 1024 * 1024;

export class ResponseTooLargeError extends Error {
	constructor() {
		super(t.tooLarge);
		this.name = 'ResponseTooLargeError';
	}
}

/** Reads an answer from the internet, but never more than `MAX_BYTES` into memory. */
export async function readBytes(response: Response): Promise<Uint8Array<ArrayBuffer>> {
	const chunks: Uint8Array[] = [];
	let size = 0;
	if (response.body) {
		// leaving the loop early also closes the connection
		for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
			size += chunk.byteLength;
			if (size > MAX_BYTES) throw new ResponseTooLargeError();
			chunks.push(chunk);
		}
	}
	const data = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		data.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return data;
}

export async function readText(response: Response): Promise<string> {
	return new TextDecoder().decode(await readBytes(response));
}
