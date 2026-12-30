import { createPublicKey, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
	encryptPayload,
	generateVapidKeys,
	isPushEndpoint,
	sendPush,
	vapidAuthorization
} from '../../../src/lib/server/push/webpush.ts';

const b64 = (value: string) => Buffer.from(value, 'base64url');

describe('Web Push encryption (RFC 8291, example from appendix A)', () => {
	it('produces exactly the encrypted message from the RFC', () => {
		const body = encryptPayload(
			Buffer.from('When I grow up, I want to be a watermelon'),
			{
				p256dh:
					'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
				auth: 'BTBZMqHH6r4Tts7J_aSIgg'
			},
			{
				serverPrivateKey: b64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
				salt: b64('DGv6ra1nlYgDCS1FRnbzlw')
			}
		);
		expect(body.toString('base64url')).toBe(
			'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
		);
	});
});

describe('VAPID', () => {
	it('signs a token for the push service that verifies with the public key', () => {
		const keys = generateVapidKeys();
		expect(b64(keys.publicKey)).toHaveLength(65);
		const now = new Date('2026-12-01T10:00:00Z');
		const header = vapidAuthorization(
			'https://web.push.apple.com/abc',
			keys,
			'https://finanzen.example',
			now
		);
		const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
		expect(match[4]).toBe(keys.publicKey);
		const claims = JSON.parse(b64(match[2]).toString());
		expect(claims).toEqual({
			aud: 'https://web.push.apple.com',
			exp: now.getTime() / 1000 + 12 * 3600,
			sub: 'https://finanzen.example'
		});
		const publicKey = createPublicKey({
			key: {
				kty: 'EC',
				crv: 'P-256',
				x: b64(keys.publicKey).subarray(1, 33).toString('base64url'),
				y: b64(keys.publicKey).subarray(33).toString('base64url')
			},
			format: 'jwk'
		});
		const ok = verify(
			'sha256',
			Buffer.from(`${match[1]}.${match[2]}`),
			{ key: publicKey, dsaEncoding: 'ieee-p1363' },
			b64(match[3])
		);
		expect(ok).toBe(true);
	});

	it('reports unsubscribed devices as gone', async () => {
		const keys = generateVapidKeys();
		const device = {
			endpoint: 'https://push.example/1',
			p256dh:
				'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
			auth: 'BTBZMqHH6r4Tts7J_aSIgg'
		};
		const calls: RequestInit[] = [];
		const result = await sendPush(
			device,
			{ title: 'x' },
			keys,
			'https://f.example',
			async (_, init) => {
				calls.push(init);
				return { status: 410 };
			}
		);
		expect(result).toBe('gone');
		const headers = calls[0].headers as Record<string, string>;
		expect(headers['Content-Encoding']).toBe('aes128gcm');
		expect(headers.Authorization).toMatch(/^vapid t=/);
	});

	it('a device with a broken key does not stop the others', async () => {
		const broken = { endpoint: 'https://push.example/2', p256dh: 'AAAA', auth: 'AAAA' };
		const result = await sendPush(
			broken,
			{ title: 'x' },
			generateVapidKeys(),
			'https://f.example',
			async () => ({ status: 201 })
		);
		expect(result).toBe('failed');
	});

	it('accepts only public addresses of push services', () => {
		expect(isPushEndpoint('https://web.push.apple.com/abc')).toBe(true);
		expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
		expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc')).toBe(true);
		for (const bad of [
			'http://web.push.apple.com/abc',
			'https://127.0.0.1:9443/x',
			'https://2130706433/x',
			'https://[::1]/x',
			'https://localhost/x',
			'https://intranet/x',
			'https://nas.local/x',
			'https://server.example.ts.net/x',
			'https://user:pw@web.push.apple.com/x',
			'https://localhost./x',
			'kein-link'
		])
			expect(isPushEndpoint(bad), bad).toBe(false);
	});
});
