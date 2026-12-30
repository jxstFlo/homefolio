// Web Push without an extra library: message encryption (RFC 8291, "aes128gcm") and
// server identification (VAPID, RFC 8292) with Node's crypto module.
// The push service of the device maker (Apple, Google, Mozilla) only sees encrypted bytes.
import {
	createCipheriv,
	createECDH,
	createHmac,
	createPrivateKey,
	generateKeyPairSync,
	randomBytes,
	sign
} from 'node:crypto';

export interface PushSubscriptionKeys {
	endpoint: string;
	/** Public key of the device, base64url (65 bytes, uncompressed P-256 point). */
	p256dh: string;
	/** Shared authentication secret, base64url (16 bytes). */
	auth: string;
}

export interface VapidKeys {
	/** base64url, uncompressed point (65 bytes) */
	publicKey: string;
	/** base64url, private scalar d (32 bytes) */
	privateKey: string;
}

const b64 = (value: string) => Buffer.from(value, 'base64url');

function hmac(key: Buffer, data: Buffer): Buffer {
	return createHmac('sha256', key).update(data).digest();
}

export function generateVapidKeys(): VapidKeys {
	const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
	const jwk = privateKey.export({ format: 'jwk' });
	const publicKey = Buffer.concat([Buffer.from([4]), b64(jwk.x!), b64(jwk.y!)]);
	return { publicKey: publicKey.toString('base64url'), privateKey: jwk.d! };
}

/**
 * Encrypts `plaintext` for one device (RFC 8291). `serverKeys` and `salt` are random for each
 * message; they can be passed in for tests with the example values from the RFC.
 */
export function encryptPayload(
	plaintext: Buffer,
	subscription: Pick<PushSubscriptionKeys, 'p256dh' | 'auth'>,
	options: { serverPrivateKey?: Buffer; salt?: Buffer; recordSize?: number } = {}
): Buffer {
	const ecdh = createECDH('prime256v1');
	if (options.serverPrivateKey) ecdh.setPrivateKey(options.serverPrivateKey);
	else ecdh.generateKeys();
	const serverPublic = ecdh.getPublicKey();
	const devicePublic = b64(subscription.p256dh);
	const salt = options.salt ?? randomBytes(16);
	const recordSize = options.recordSize ?? 4096;

	const sharedSecret = ecdh.computeSecret(devicePublic);
	const prkKey = hmac(b64(subscription.auth), sharedSecret);
	const keyInfo = Buffer.concat([
		Buffer.from('WebPush: info\0'),
		devicePublic,
		serverPublic,
		Buffer.from([1])
	]);
	const ikm = hmac(prkKey, keyInfo);
	const prk = hmac(salt, ikm);
	const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
	const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);

	// one record: the message plus the delimiter 0x02 ("last record")
	const cipher = createCipheriv('aes-128-gcm', cek, nonce);
	const encrypted = Buffer.concat([
		cipher.update(Buffer.concat([plaintext, Buffer.from([2])])),
		cipher.final(),
		cipher.getAuthTag()
	]);
	const header = Buffer.alloc(16 + 4 + 1);
	salt.copy(header, 0);
	header.writeUInt32BE(recordSize, 16);
	header.writeUInt8(serverPublic.length, 20);
	return Buffer.concat([header, serverPublic, encrypted]);
}

/** Signed token that tells the push service who sends (RFC 8292). */
export function vapidAuthorization(
	endpoint: string,
	keys: VapidKeys,
	subject: string,
	now: Date = new Date()
): string {
	const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
	const header = encode({ typ: 'JWT', alg: 'ES256' });
	const claims = encode({
		aud: new URL(endpoint).origin,
		exp: Math.floor(now.getTime() / 1000) + 12 * 60 * 60,
		sub: subject
	});
	const publicKey = b64(keys.publicKey);
	const key = createPrivateKey({
		key: {
			kty: 'EC',
			crv: 'P-256',
			d: keys.privateKey,
			x: publicKey.subarray(1, 33).toString('base64url'),
			y: publicKey.subarray(33, 65).toString('base64url')
		},
		format: 'jwk'
	});
	const signature = sign('sha256', Buffer.from(`${header}.${claims}`), {
		key,
		dsaEncoding: 'ieee-p1363'
	}).toString('base64url');
	return `vapid t=${header}.${claims}.${signature}, k=${keys.publicKey}`;
}

const SEND_TIMEOUT_MS = 15_000;

/**
 * Whether an address can belong to a push service: public host names over HTTPS only – never an
 * IP address, this machine or another device in the home network or tailnet.
 */
export function isPushEndpoint(value: string): boolean {
	const url = URL.parse(value);
	if (!url || url.protocol !== 'https:' || url.username || url.password) return false;
	const host = url.hostname.replace(/\.$/, '');
	if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[')) return false;
	return !/\.(localhost|local|internal|lan|home|arpa|ts\.net)$/.test(host);
}

export type FetchLike = (url: string, init: RequestInit) => Promise<{ status: number }>;

/**
 * Sends one notification. Returns `gone` when the device has unsubscribed (the subscription
 * should then be deleted).
 */
export async function sendPush(
	subscription: PushSubscriptionKeys,
	payload: object,
	keys: VapidKeys,
	subject: string,
	fetchImpl: FetchLike = fetch
): Promise<'sent' | 'gone' | 'failed'> {
	try {
		// inside the try: a device with an unusable key must not stop the messages to the others
		const body = encryptPayload(Buffer.from(JSON.stringify(payload)), subscription);
		const response = await fetchImpl(subscription.endpoint, {
			method: 'POST',
			headers: {
				TTL: String(24 * 60 * 60),
				Urgency: 'normal',
				'Content-Type': 'application/octet-stream',
				'Content-Encoding': 'aes128gcm',
				Authorization: vapidAuthorization(subscription.endpoint, keys, subject)
			},
			body: new Uint8Array(body),
			redirect: 'manual', // push services never redirect
			signal: AbortSignal.timeout(SEND_TIMEOUT_MS)
		});
		if (response.status === 404 || response.status === 410) return 'gone';
		return response.status >= 200 && response.status < 300 ? 'sent' : 'failed';
	} catch {
		return 'failed';
	}
}
