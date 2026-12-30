import { expect, test } from './test.ts';
import { chooseAccount, chooseCategory, confirm, toast } from './helpers.ts';

// Named "zz-" so it runs late: its account and bookings change the sums other tests compare.

/** A line as the automation on the iPhone writes it: time;amount;card;merchant. */
const line = (minutesAgo: number, amount: string, card: string, merchant: string) => {
	const time = new Date(Date.now() - minutesAgo * 60_000);
	return `${time.toISOString().slice(0, 19)}Z;${amount};${card};${merchant}`;
};

test('payments with the phone: booked once, unclear ones wait in the app', async ({
	page,
	request
}, info) => {
	const p = info.project.name;
	const shop = `Tankstelle ${p}`;
	const cafe = `Cafe ${p}`;
	const abroad = `Boulangerie ${p}`;
	const url = `${info.project.use.baseURL}/api/kurzbefehl/zahlungen`;
	const card = `Testkarte ${p}`;

	// with a single account there would be nothing to ask
	await page.goto('/konten/neu');
	await page.getByLabel('Name', { exact: true }).fill(`Zweitkonto ${p}`);
	await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
	await expect(page).toHaveURL('/konten');

	await page.goto('/einstellungen');
	await page.getByRole('button', { name: 'Zugangsschlüssel erstellen' }).click();
	const key = (await page.getByTestId('new-token').textContent())!.trim();
	const send = async (lines: string[], authorization = `Bearer ${key}`) => {
		const answer = await request.post(url, {
			headers: { authorization, cookie: '' },
			data: { zahlungen: lines.join('\n') + '\n' }
		});
		return { status: answer.status(), text: await answer.text() };
	};

	expect((await send([], 'Bearer falsch')).status).toBe(401);

	// a card the app does not know yet: it asks for the account
	const list = [line(30, '41,23 €', card, shop)];
	expect((await send(list)).text).toContain('1 Zahlung ist noch nicht gebucht');
	await page.goto('/');
	await page.getByRole('link', { name: /Zahlung mit dem iPhone ist noch nicht gebucht/ }).click();
	const open = page.getByTestId('wallet-payments');
	await expect(open).toContainText(`Welches Konto gehört zu „${card}“?`);
	await page.screenshot({ path: info.outputPath('zahlungen.png'), fullPage: true });
	await open.getByRole('button', { name: new RegExp(shop) }).click();
	await confirm(page, 'Buchen');
	const sheet = page.getByTestId('form-sheet');
	await expect(sheet.getByLabel('Betrag', { exact: true })).toHaveValue('41,23');
	await chooseAccount(page, 'Konto', 'Girokonto');
	await chooseCategory(page, 'Freizeit');
	await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(sheet).toHaveCount(0);
	await expect(open).toHaveCount(0);

	// from now on by itself – and the whole list again changes nothing
	list.push(line(20, '3,57 €', card, cafe), line(10, '12,00 $', card, abroad));
	const second = await send(list);
	expect(second.status).toBe(201);
	expect(second.text).toMatch(
		/^3,57\s€ gebucht \(Cafe .* · Girokonto\)\. 1 Zahlung ist noch nicht/
	);
	expect((await send(list)).text).not.toContain('gebucht (');
	await page.goto(`/buchungen?q=${encodeURIComponent(cafe)}`);
	await expect(page.getByRole('link', { name: new RegExp(cafe) })).toHaveCount(1);
	await page.goto(`/buchungen?q=${encodeURIComponent(shop)}`);
	await expect(page.getByRole('link', { name: new RegExp(shop) })).toHaveCount(1);

	// another currency is never booked as euros; "Verwerfen" can be undone
	await page.goto('/buchungen');
	await expect(open).toContainText('Andere Währung: 12,00 $');
	await open.getByRole('button', { name: new RegExp(abroad) }).click();
	await confirm(page, 'Verwerfen');
	await expect(open).toHaveCount(0);
	await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
	await expect(open).toContainText(abroad);
	await open.getByRole('button', { name: new RegExp(abroad) }).click();
	await confirm(page, 'Verwerfen');
	await expect(open).toHaveCount(0);
	expect((await send(list)).text).toBe('Keine neuen Zahlungen.');

	await page.goto('/einstellungen');
	await expect(page.getByTestId('wallet-last')).toHaveText(/\d{2}\.\d{2}\.\d{4}/);
	await page.getByTestId('api-tokens').getByRole('button').first().click();
	await confirm(page, 'Zugangsschlüssel löschen');
	await expect(toast(page)).toContainText('gelöscht');
});
