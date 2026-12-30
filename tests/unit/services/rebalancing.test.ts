import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { planRebalancing } from '../../../src/lib/domain/rebalancing.ts';
import { cents, priceE4, units, type Quantity } from '../../../src/lib/money/index.ts';
import { createAccount } from '../../../src/lib/server/services/accounts.ts';
import { exportAllJson } from '../../../src/lib/server/services/data-export.ts';
import {
	createSecurity,
	createTrade,
	deleteSecurity,
	PortfolioError,
	setPrice
} from '../../../src/lib/server/services/portfolio.ts';
import {
	listRebalancingItems,
	saveRebalancing
} from '../../../src/lib/server/services/rebalancing.ts';
import { getSetting } from '../../../src/lib/server/settings.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
let world: string;
let bitcoin: string;
let bonds: string;
beforeEach(() => {
	test = createTestDb();
	const depot = (name: string, type: 'brokerage' | 'crypto_wallet') =>
		createAccount(test.db, {
			name,
			bankId: null,
			type,
			openingBalanceCents: cents(0),
			openingDate: '2026-01-01',
			includeInNetWorth: true
		});
	const security = (name: string, kind: 'etf' | 'crypto') =>
		createSecurity(test.db, {
			name,
			isin: null,
			symbol: null,
			kind,
			currency: 'EUR',
			priceFetch: false
		});
	const buy = (accountId: string, securityId: string, quantity: Quantity) =>
		createTrade(test.db, {
			accountId,
			securityId,
			date: '2026-11-02',
			type: 'buy',
			quantity,
			price: priceE4(1_000_000),
			amountCents: null,
			feesCents: cents(0),
			taxesCents: cents(0),
			splitRatio: null,
			note: null,
			cashAccountId: null
		});
	const [one, two, wallet] = [
		depot('Depot 1', 'brokerage'),
		depot('Depot 2', 'brokerage'),
		depot('Wallet', 'crypto_wallet')
	];
	world = security('Welt-ETF', 'etf');
	bitcoin = security('Bitcoin', 'crypto');
	bonds = security('Anleihen-ETF', 'etf');
	buy(one, world, units(5));
	buy(two, world, units(3));
	buy(wallet, bitcoin, units(2));
	setPrice(test.db, world, '2026-12-01', priceE4(1_100_000), 'manual');
	setPrice(test.db, bitcoin, '2026-12-02', priceE4(1_500_000), 'manual');
});
afterEach(() => test.cleanup());

const rules = { toleranceBp: 300, minOrderCents: cents(2_500), wholeUnits: false };

describe('rebalancing service', () => {
	it('adds up the same security over all depots and wallets', () => {
		const items = listRebalancingItems(test.db);
		// 8 × 110 € and 2 × 150 €; bonds are not held and come last
		expect(items.map((i) => [i.name, i.quantity, i.valueCents, i.priceDate, i.goalBp])).toEqual([
			['Welt-ETF', units(8), 88_000, '2026-12-01', null],
			['Bitcoin', units(2), 30_000, '2026-12-02', null],
			['Anleihen-ETF', 0n, 0, null, null]
		]);
	});

	it('saves goals and rules; whole units never apply to crypto', () => {
		saveRebalancing(test.db, {
			...rules,
			wholeUnits: true,
			targets: [
				{ securityId: world, targetBp: 8_000 },
				{ securityId: bitcoin, targetBp: 2_000 }
			]
		});
		const items = listRebalancingItems(test.db);
		expect(items.map((i) => [i.goalBp, i.decimals])).toEqual([
			[8_000, 0],
			[2_000, 8],
			[null, 0]
		]);
		// 1.180 € + 320 € = 1.500 €: goals 1.200 / 300 → 320 € for the ETF = 2 whole units, 100 € stay
		const plan = planRebalancing(
			items.filter((i) => i.goalBp !== null),
			{ ...rules, depositCents: cents(32_000), allowSales: false }
		);
		expect(plan).toMatchObject({
			status: 'ok',
			orders: [{ side: 'buy', id: world, quantity: units(2), amountCents: 22_000 }],
			leftoverCents: 10_000
		});
	});

	it('refuses goals that do not add up to 100 % and keeps the old ones', () => {
		const save = (targetBp: number) => () =>
			saveRebalancing(test.db, { ...rules, targets: [{ securityId: world, targetBp }] });
		expect(save(9_050)).toThrow(PortfolioError);
		expect(save(9_050)).toThrow(/ergeben 90,50\s%. Es fehlen noch 9,50\s%/);
		expect(() =>
			saveRebalancing(test.db, {
				...rules,
				targets: [
					{ securityId: world, targetBp: 9_000 },
					{ securityId: bitcoin, targetBp: 2_000 }
				]
			})
		).toThrow(/110,00\s%. Es sind 10,00\s% zu viel/);
		expect(getSetting(test.db, 'rebalancing').targets).toEqual([]);
	});

	it('a deleted security leaves goals that need attention instead of wrong numbers', () => {
		saveRebalancing(test.db, {
			...rules,
			targets: [
				{ securityId: world, targetBp: 7_000 },
				{ securityId: bonds, targetBp: 3_000 }
			]
		});
		deleteSecurity(test.db, bonds);
		const items = listRebalancingItems(test.db).filter((i) => i.goalBp !== null);
		expect(planRebalancing(items, { ...rules, depositCents: cents(0), allowSales: false })).toEqual(
			{ status: 'sum', sumBp: 7_000 }
		);
	});

	it('is part of the export', () => {
		saveRebalancing(test.db, { ...rules, targets: [{ securityId: world, targetBp: 10_000 }] });
		const data = JSON.parse(exportAllJson(test.db, 'test'));
		const row = data.tables.settings.find((r: { key: string }) => r.key === 'rebalancing');
		expect(JSON.parse(row.value).targets).toEqual([{ securityId: world, targetBp: 10_000 }]);
	});
});
