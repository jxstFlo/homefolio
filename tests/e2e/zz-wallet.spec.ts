import { expect, test } from './test.ts';
import type { Page } from '@playwright/test';
import { chooseOption, pick, toast } from './helpers.ts';

/** The row is called "Depot" or "Wallet", depending on what is selected. */
async function pickHolding(page: Page, name: string) {
	const row = page.locator('[data-picker="Depot"], [data-picker="Wallet"]').last();
	const label = await row.getAttribute('data-picker');
	await row.click();
	await chooseOption(page, label!, name);
}

// Named "zz-" so it runs late: the coins change the net worth other tests compare.

test('crypto wallets: 18 decimals, transfer with cost basis, network fee in coins', async ({
	page
}, info) => {
	const p = info.project.name;
	const exchange = `Börse ${p}`;
	const ledger = `Hardware ${p}`;
	const coin = `Ether ${p}`;

	// two wallets – a wallet has no euro opening balance
	for (const name of [exchange, ledger]) {
		await page.goto('/konten/neu');
		await page.getByLabel('Name', { exact: true }).fill(name);
		await pick(page, 'Kontoart', 'Krypto-Wallet');
		await expect(page.getByLabel('Startsaldo', { exact: true })).toHaveCount(0);
		await page.getByRole('button', { name: 'Konto anlegen', exact: true }).click();
		await expect(page).toHaveURL('/konten');
	}

	// a coin with 18 decimals
	await page.goto('/depot/wertpapiere/neu');
	await page.getByLabel('Name', { exact: true }).fill(coin);
	await pick(page, 'Art', 'Krypto');
	await pick(page, 'Nachkommastellen', '18 (Ethereum & Co.)');
	await page.getByLabel('Kurse täglich automatisch abrufen', { exact: true }).uncheck();
	await page.getByRole('button', { name: 'Wertpapier anlegen', exact: true }).click();
	await expect(toast(page)).toContainText('Gespeichert');

	// buy 0,123456789012345678 ETH at 2.000 € = 246,91 €
	await page.goto('/depot/transaktionen/neu');
	await pickHolding(page, exchange);
	await pick(page, 'Coin', coin);
	await expect(page.getByText('Bis zu 18 Nachkommastellen.')).toBeVisible();
	await page.getByLabel('Menge', { exact: true }).fill('0,123456789012345678');
	await page.getByLabel('Kurs in €', { exact: true }).fill('2000');
	await expect(page.getByTestId('trade-preview')).toHaveText(/Ergibt 246,91\s€/);
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/depot/transaktionen');

	// move 0,1 ETH to the hardware wallet – no gain, the cost goes along
	await page.goto('/depot/transaktionen/neu');
	await pick(page, 'Art', 'Übertrag in anderes Wallet/Depot');
	await pick(page, 'Von', exchange);
	await pick(page, 'Nach', ledger);
	await pick(page, 'Coin', coin);
	await page.getByLabel('Menge', { exact: true }).fill('0,2');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByRole('alert').first()).toContainText('nur 0,123456789012345678');
	await page.getByLabel('Menge', { exact: true }).fill('0,1');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/depot/transaktionen');

	// network fee of one wei, paid in coins
	await page.goto('/depot/transaktionen/neu');
	await pickHolding(page, exchange);
	await pick(page, 'Art', 'Gebühr');
	await pick(page, 'Coin', coin);
	await page.getByLabel('Gebühr in Coins', { exact: true }).fill('0,000000000000000001');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL('/depot/transaktionen');

	// the depot tab shows both wallets with their exact amounts and cost
	await page.goto('/depot');
	const inWallet = (wallet: string) =>
		page.getByTestId('positions').getByRole('link', { name: new RegExp(`${coin} ${wallet}`) });
	await expect(inWallet(exchange)).toBeVisible();
	// 0,1 / 0,123456789012345678 × 246,91 € = 200,00 €
	await expect(inWallet(ledger)).toContainText('200,00');
	await page.screenshot({ path: info.outputPath('wallets.png'), fullPage: true });
	await inWallet(ledger).click();
	const holdings = page.getByTestId('position').getByRole('listitem');
	await expect(holdings.filter({ hasText: exchange })).toContainText('0,023456789012345677');
	await expect(holdings.filter({ hasText: ledger })).toContainText('0,1');

	// coins have no region: the insights of a wallet start with the classes
	await page.goto('/konten');
	await page.getByRole('link', { name: new RegExp(ledger) }).click();
	await page.getByRole('link', { name: /^Insights/ }).click();
	await expect(page.getByTestId('look-through')).toContainText('Krypto');
	await expect(page.getByTestId('look-through-excluded')).toHaveCount(0);

	// the net worth lists crypto as its own class
	await page.goto('/vermoegen');
	await expect(page.getByText('Krypto', { exact: true })).toBeVisible();
});
