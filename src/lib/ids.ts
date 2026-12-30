const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

/**
 * Creates a UUID v7 (RFC 9562): 48 bit Unix time in milliseconds followed by random bits.
 * Works in Node and in the browser, so records can be created on the client (offline entry).
 */
export function uuidv7(now: number = Date.now()): string {
	return uuidv7From(now, crypto.getRandomValues(new Uint8Array(16)));
}

/** UUID v7 from given bytes instead of random ones: the same input always gives the same id. */
export function uuidv7From(now: number, source: Uint8Array): string {
	const bytes = Uint8Array.from(source.subarray(0, 16));

	let time = now;
	for (let i = 5; i >= 0; i--) {
		bytes[i] = time % 256;
		time = Math.floor(time / 256);
	}
	bytes[6] = (bytes[6] & 0x0f) | 0x70;
	bytes[8] = (bytes[8] & 0x3f) | 0x80;

	let out = '';
	for (let i = 0; i < 16; i++) {
		if (i === 4 || i === 6 || i === 8 || i === 10) out += '-';
		out += HEX[bytes[i]];
	}
	return out;
}

/** When a UUID v7 was created (Unix time in milliseconds). */
export function uuidTime(id: string): number {
	return parseInt(id.replaceAll('-', '').slice(0, 12), 16);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isUuid(value: unknown): value is string {
	return typeof value === 'string' && UUID_PATTERN.test(value);
}
