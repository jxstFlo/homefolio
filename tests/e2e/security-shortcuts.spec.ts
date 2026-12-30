import { expect, test } from './test.ts';
import { confirm, toast } from './helpers.ts';

test('passkey: set up Face ID in the settings, then sign in without the password', async ({
	page,
	context,
	browserName
}, info) => {
	test.skip(browserName !== 'chromium' || info.project.name !== 'desktop', 'virtual authenticator');
	// A virtual authenticator stands in for Face ID.
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true
		}
	});

	await page.goto('/einstellungen');
	await page.getByRole('button', { name: 'Face ID einrichten' }).click();
	await expect(toast(page)).toContainText('Face ID ist eingerichtet');
	await expect(
		page.getByTestId('passkeys').getByRole('button', { name: /Passkey|Linux|Chrome/ })
	).toHaveCount(1);

	// signed out on this device (the session of the other tests stays valid)
	await context.clearCookies();
	await page.goto('/buchungen');
	await expect(page).toHaveURL(/\/login/);
	await page.getByTestId('passkey-login').click();
	await expect(page).toHaveURL('/buchungen');
	await expect(page.getByRole('heading', { level: 1, name: 'Buchungen' })).toBeVisible();

	// remove it again
	await page.goto('/einstellungen');
	await page.getByTestId('passkeys').getByRole('button').first().click();
	await confirm(page, 'Passkey entfernen');
	await expect(toast(page)).toContainText('Passkey entfernt');
});

test('shortcuts: an access key books an expense from outside the app', async ({
	page,
	request
}, info) => {
	const payee = `Siri ${info.project.name}`;
	const api = (path: string) => `${info.project.use.baseURL}${path}`;

	// without a key nothing happens
	const denied = await request.post(api('/api/kurzbefehl/buchung'), {
		data: { betrag: '1,00' },
		headers: { cookie: '' }
	});
	expect(denied.status()).toBe(401);

	await page.goto('/einstellungen');
	await page.getByRole('button', { name: 'Zugangsschlüssel erstellen' }).click();
	const key = (await page.getByTestId('new-token').textContent())!.trim();
	expect(key).toMatch(/^fin_/);
	await page
		.getByRole('dialog', { name: 'Dein Zugangsschlüssel' })
		.getByRole('button', { name: 'Schließen', exact: true })
		.click();

	const headers = { authorization: `Bearer ${key}`, cookie: '' };
	const categories = await request.get(api('/api/kurzbefehl/kategorien'), { headers });
	expect(await categories.text()).toContain('Lebensmittel');

	const booked = await request.post(api('/api/kurzbefehl/buchung'), {
		headers,
		data: { betrag: '7,30', kategorie: 'Lebensmittel', empfaenger: payee }
	});
	expect(booked.status()).toBe(201);
	expect(await booked.text()).toMatch(/^Ausgabe 7,30\s€ \(Lebensmittel · Siri/);

	const wrong = await request.post(api('/api/kurzbefehl/buchung'), {
		headers,
		data: { betrag: '7,30', kategorie: 'Gibtsnicht' }
	});
	expect(wrong.status()).toBe(400);
	expect(await wrong.text()).toContain('Gibtsnicht');

	await page.goto(`/buchungen?q=${encodeURIComponent(payee)}`);
	await expect(page.getByRole('link', { name: new RegExp(payee) })).toContainText('-7,30');

	// a deleted key stops working
	await page.goto('/einstellungen');
	await page
		.getByTestId('api-tokens')
		.getByRole('button', { name: /Kurzbefehl iPhone/ })
		.first()
		.click();
	await confirm(page, 'Zugangsschlüssel löschen');
	await expect(toast(page)).toContainText('gelöscht');
	const after = await request.get(api('/api/kurzbefehl/kategorien'), { headers });
	expect(after.status()).toBe(401);
});

test('push: a device can register for notifications', async ({ page, request }, info) => {
	const api = (path: string) => `${info.project.use.baseURL}${path}`;
	const keys = await (await request.get(api('/api/push'))).json();
	expect(Buffer.from(keys.publicKey, 'base64url')).toHaveLength(65);

	const endpoint = `https://push.example/${info.project.name}`;
	const subscribed = await request.post(api('/api/push'), {
		data: {
			endpoint,
			keys: {
				p256dh:
					'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
				auth: 'BTBZMqHH6r4Tts7J_aSIgg'
			}
		}
	});
	expect(subscribed.status()).toBe(201);
	await page.goto('/einstellungen');
	await expect(page.getByTestId('push')).toContainText('Gerät');
	await expect(page.getByTestId('push')).toContainText('Budget-Warnungen');

	// switching a kind of message off is saved right away
	await page.getByLabel('Fällige Daueraufträge').uncheck();
	await expect(toast(page)).toContainText('Gespeichert');
	await page.reload();
	await expect(page.getByLabel('Fällige Daueraufträge')).not.toBeChecked();
	await page.getByLabel('Fällige Daueraufträge').check();
	await expect(toast(page)).toContainText('Gespeichert');

	await request.delete(api('/api/push'), { data: { endpoint } });
});
