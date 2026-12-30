// More or less gold counts from its day on: the past keeps its value,
// a purchase is no gain and paying for it is no loss. All numbers are invented and calculated
// by hand: 1 ounce = 2.000 € until 9 November, 2.200 € from 10 November on.
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fxRates, snapshots } from '../../../src/lib/db/schema.ts';
import { rangeChange } from '../../../src/lib/domain/networth.ts';
import { cents, fromMicro, priceE4, quantity, units } from '../../../src/lib/money/index.ts';
import {
	createAccount,
	getAccount,
	setValuation,
	updateAccount
} from '../../../src/lib/server/services/accounts.ts';
import {
	deleteQuantityChange,
	getPriceLink,
	linkedValues,
	quantityFlows,
	savePriceLink,
	saveQuantityChange,
	startQuantityProblem,
	type PriceLinkInput
} from '../../../src/lib/server/services/asset-prices.ts';
import { netWorthHistory } from '../../../src/lib/server/services/changes.ts';
import { exportAllJson } from '../../../src/lib/server/services/data-export.ts';
import { setFxRate, setPrice } from '../../../src/lib/server/services/portfolio.ts';
import { rebuildSnapshots } from '../../../src/lib/server/services/snapshots.ts';
import { createTransaction } from '../../../src/lib/server/services/transactions.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

const TODAY = '2026-11-20';
let test: TestDb;
let gold: string;
let giro: string;

const link: PriceLinkInput = {
	source: 'gold',
	ticker: null,
	currency: 'USD',
	quantity: units(2),
	unit: 'oz',
	priceUnit: 'oz',
	finenessE4: null,
	premiumBp: 0
};

beforeEach(() => {
	test = createTestDb();
	const account = (name: string, type: 'asset' | 'checking', opening: number) =>
		createAccount(test.db, {
			name,
			bankId: null,
			type,
			openingBalanceCents: cents(opening),
			openingDate: '2026-11-01',
			includeInNetWorth: true
		});
	gold = account('Goldmünzen', 'asset', 0);
	giro = account('Girokonto', 'checking', 1_000_000);
	savePriceLink(test.db, gold, link);
	const security = getPriceLink(test.db, gold)!.securityId;
	setFxRate(test.db, '2026-11-01', 'USD', 1_000_000);
	setPrice(test.db, security, '2026-11-01', priceE4(20_000_000), 'manual');
	setPrice(test.db, security, '2026-11-10', priceE4(22_000_000), 'manual');
});
afterEach(() => test.cleanup());

const change = (date: string, ounces: number, id: string | null = null) =>
	saveQuantityChange(test.db, gold, id, { date, quantity: units(ounces), note: null });
const pay = (date: string, euros: number, from = giro, to = gold) =>
	createTransaction(test.db, {
		type: 'transfer',
		date,
		amountCents: cents(euros * 100),
		accountId: from,
		toAccountId: to,
		categoryId: null,
		payee: null,
		note: null
	});
const value = (date: string) =>
	test.db
		.select({ value: snapshots.valueCents })
		.from(snapshots)
		.where(and(eq(snapshots.accountId, gold), eq(snapshots.date, date)))
		.get()?.value;
const netChange = (today = TODAY) => {
	const { points, outside } = netWorthHistory(test.db, today);
	return rangeChange(points, 'Max', today, outside)?.changeCents;
};

describe('quantity of a day', () => {
	it('without an entry the quantity counts from the start, as before', () => {
		rebuildSnapshots(test.db, TODAY);
		expect(value('2026-11-01')).toBe(400_000);
		expect(value('2026-11-10')).toBe(440_000);
		expect(linkedValues(test.db, TODAY).get(gold)?.valueCents).toBe(440_000);
	});

	it('another ounce counts from its day on, days before keep their value', () => {
		expect(change('2026-11-12', 1)).toBeNull();
		rebuildSnapshots(test.db, TODAY);
		expect(value('2026-11-01')).toBe(400_000);
		expect(value('2026-11-11')).toBe(440_000);
		expect(value('2026-11-12')).toBe(660_000); // 3 × 2.200
		expect(linkedValues(test.db, TODAY).get(gold)?.valueCents).toBe(660_000);
		expect(linkedValues(test.db, '2026-11-11').get(gold)?.valueCents).toBe(440_000);
	});

	it('an entry for a later day counts on its day', () => {
		expect(change('2026-11-25', 1)).toBeNull();
		expect(linkedValues(test.db, TODAY).get(gold)?.valueCents).toBe(440_000);
		expect(linkedValues(test.db, '2026-11-25').get(gold)?.valueCents).toBe(660_000);
	});

	it('grams: 100 g plus 50 g, and the entry stays right when the unit changes', () => {
		savePriceLink(test.db, gold, { ...link, unit: 'g', quantity: units(100) });
		expect(
			saveQuantityChange(test.db, gold, null, {
				date: '2026-11-12',
				quantity: units(50),
				note: null
			})
		).toBeNull();
		// 150 g ÷ 31,1034768 × 2.200 € = 10.609,75 €; 100 g = 7.073,16 €
		expect(linkedValues(test.db, TODAY).get(gold)?.valueCents).toBe(1_060_975);
		expect(linkedValues(test.db, '2026-11-11').get(gold)?.valueCents).toBe(707_316);
		// 0,1 kg at the start + 50 g
		savePriceLink(test.db, gold, { ...link, unit: 'kg', quantity: fromMicro(100_000) });
		expect(linkedValues(test.db, TODAY).get(gold)?.valueCents).toBe(1_060_975);
	});

	it('corrects and removes an entry', () => {
		change('2026-11-12', 1);
		const { id } = getPriceLink(test.db, gold)!.changes[0];
		expect(change('2026-11-13', 2, id)).toBeNull();
		expect(getPriceLink(test.db, gold)!.changes).toHaveLength(1);
		expect(linkedValues(test.db, TODAY).get(gold)?.valueCents).toBe(880_000);
		expect(linkedValues(test.db, '2026-11-12').get(gold)?.valueCents).toBe(440_000);
		expect(deleteQuantityChange(test.db, gold, id)).toBeNull();
		expect(linkedValues(test.db, TODAY).get(gold)?.valueCents).toBe(440_000);
	});

	it('never less than nothing, on no day', () => {
		expect(change('2026-11-12', -3)).toMatch(/12\.11\.2026/);
		expect(change('2026-11-12', 1)).toBeNull();
		expect(change('2026-11-14', -3)).toBeNull();
		expect(linkedValues(test.db, TODAY).get(gold)?.valueCents).toBe(0);
		// the sale needs the purchase and the two ounces at the start
		const bought = getPriceLink(test.db, gold)!.changes[0].id;
		expect(deleteQuantityChange(test.db, gold, bought)).toMatch(/14\.11\.2026/);
		expect(startQuantityProblem(test.db, gold, { quantity: units(1), unit: 'oz' })).toMatch(
			/14\.11\.2026/
		);
		expect(startQuantityProblem(test.db, gold, { quantity: units(2), unit: 'oz' })).toBeNull();
		expect(startQuantityProblem(test.db, gold, { quantity: units(2), unit: 'piece' })).toMatch(
			/Einheit/
		);
	});

	it('an absurd quantity is refused and an absurd value never stops the app', () => {
		expect(change('2026-11-12', 999_999_999_999)).toMatch(/zu groß/);
		const huge = { quantity: units(999_999_999_999), unit: 'oz' } as const;
		expect(startQuantityProblem(test.db, gold, huge)).toMatch(/zu groß/);
		expect(startQuantityProblem(test.db, null, huge)).toMatch(/zu groß/);
		// stored by an earlier version or caused by a mistyped price: no value instead of an error
		savePriceLink(test.db, gold, { ...link, ...huge });
		expect(() => netWorthHistory(test.db, TODAY)).not.toThrow();
		expect(linkedValues(test.db, TODAY).get(gold)?.valueCents ?? 0).toBe(0);
	});

	it('not before the first day, and only for an asset with a price', () => {
		expect(change('2026-10-31', 1)).toMatch(/ab dem 01\.11\.2026/);
		expect(change('2026-11-01', 1)).toBeNull();
		rebuildSnapshots(test.db, TODAY);
		expect(value('2026-11-01')).toBe(600_000);
		expect(netChange()).toBe(60_000); // 3 × 200, the first value is no gain
		savePriceLink(test.db, gold, null);
		expect(change('2026-11-12', 1)).toMatch(/keinem Preis/);
	});
});

describe('change of the net worth', () => {
	// the two ounces gain 2 × 200 € = 400 € in every case
	it('a purchase without a payment is no gain', () => {
		change('2026-11-12', 1);
		expect(netChange()).toBe(40_000);
	});

	it('a purchase paid by transfer: only the premium of the dealer counts', () => {
		change('2026-11-12', 1);
		pay('2026-11-12', 2_300);
		expect(netChange()).toBe(30_000); // 400 − 100
	});

	it('paid some days before or after the purchase', () => {
		pay('2026-11-11', 2_300);
		expect(netChange('2026-11-13')).toBe(40_000); // the money is under way, not lost
		change('2026-11-14', 1);
		expect(netChange('2026-11-13')).toBe(40_000);
		expect(netChange()).toBe(30_000);
	});

	it('paid after the delivery', () => {
		change('2026-11-12', 1);
		pay('2026-11-16', 2_300);
		expect(netChange('2026-11-14')).toBe(40_000);
		expect(netChange()).toBe(30_000);
	});

	it('a payment without a quantity is neither loss nor gain, and it is pointed out', () => {
		pay('2026-11-12', 2_300);
		expect(netChange()).toBe(40_000);
		expect(linkedValues(test.db, TODAY).get(gold)?.valueCents).toBe(440_000);
		expect(quantityFlows(test.db, gold, TODAY).unmatched).toEqual([
			{ date: '2026-11-12', amountCents: 230_000 }
		]);
		change('2026-11-12', 1);
		expect(quantityFlows(test.db, gold, TODAY).unmatched).toEqual([]);
	});

	it('money moved before the first day does not make the gold a gain', () => {
		pay('2026-10-30', 100);
		expect(netChange('2026-10-31')).toBe(0);
		expect(netChange('2026-11-01')).toBe(0);
		expect(netChange()).toBe(40_000);
	});

	it('paid before the first day, one ounce more after it', () => {
		pay('2026-10-30', 2_300);
		change('2026-11-12', 1);
		expect(netChange('2026-10-31')).toBe(0);
		expect(netChange('2026-11-11')).toBe(40_000);
		expect(netChange()).toBe(30_000); // 400 − 100 for the dealer
	});

	it('no reminder when the quantity is there but does not fit one payment', () => {
		// 4.900 € for two ounces that were entered one by one
		pay('2026-11-12', 4_900);
		change('2026-11-12', 1);
		expect(quantityFlows(test.db, gold, TODAY).unmatched).toEqual([]);
		change('2026-11-13', 1);
		expect(quantityFlows(test.db, gold, TODAY).unmatched).toEqual([]);
		expect(netChange()).toBe(40_000);
	});

	it('a second payment is still pointed out when the only entry belongs to the first', () => {
		pay('2026-11-12', 2_300);
		change('2026-11-12', 1);
		pay('2026-11-14', 2_250);
		expect(quantityFlows(test.db, gold, TODAY).unmatched).toEqual([
			{ date: '2026-11-14', amountCents: 225_000 }
		]);
		expect(netChange()).toBe(30_000);
	});

	it('a part payment does not turn the rest into a gain', () => {
		change('2026-11-12', 1);
		pay('2026-11-12', 1_000);
		expect(netChange()).toBe(40_000);
	});

	it('a sale: the money on the account is no gain, only the discount counts', () => {
		change('2026-11-12', -1);
		pay('2026-11-12', 2_150, gold, giro);
		expect(netChange()).toBe(35_000); // 400 − 50
	});
});

describe('the start is older than the first known price', () => {
	// 2 ounces since 1 October, prices only from 1 November on
	const early = () =>
		updateAccount(test.db, gold, { ...getAccount(test.db, gold)!, openingDate: '2026-10-01' });
	beforeEach(early);

	it('the gold is new in the app and no gain', () => {
		// 2 × (2.200 € − 2.000 €) = 400 €
		expect(netChange()).toBe(40_000);
		expect(netWorthHistory(test.db, TODAY).outside).toContainEqual({
			date: '2026-11-01',
			amountCents: 1_400_000
		});
	});

	it('paid before the first price', () => {
		pay('2026-10-05', 3_900);
		expect(netChange()).toBe(40_000);
	});

	it('paid on the day of the first price', () => {
		pay('2026-11-01', 3_900);
		expect(netChange()).toBe(40_000);
	});

	it('one ounce more, bought and paid before the first price', () => {
		change('2026-10-10', 1);
		pay('2026-10-10', 1_950);
		// 3 × 200 €
		expect(netChange()).toBe(60_000);
		expect(quantityFlows(test.db, gold, TODAY).unmatched).toEqual([]);
	});

	it('bought before the first price and paid after it', () => {
		change('2026-10-25', 1);
		pay('2026-11-03', 1_950);
		expect(netChange()).toBe(60_000);
		expect(quantityFlows(test.db, gold, TODAY).unmatched).toEqual([]);
	});

	it('paid before the first price and bought after it', () => {
		pay('2026-10-25', 2_000);
		change('2026-11-03', 1);
		expect(netChange()).toBe(60_000);
	});

	it('a value entered by hand before the first price is no gain either', () => {
		setValuation(test.db, gold, '2026-10-15', cents(390_000), null);
		expect(netChange()).toBe(40_000);
	});

	it('an exchange rate that is only known later counts like a missing price', () => {
		test.db.delete(fxRates).run();
		setFxRate(test.db, '2026-11-05', 'USD', 1_000_000);
		rebuildSnapshots(test.db, TODAY);
		expect(netChange()).toBe(40_000);
	});
});

describe('storage', () => {
	it('is part of the export and goes away with the price link', () => {
		change('2026-11-12', 1);
		const { tables } = JSON.parse(exportAllJson(test.db, 'test')) as {
			tables: Record<string, Record<string, unknown>[]>;
		};
		expect(tables.asset_quantity_changes).toMatchObject([
			{ date: '2026-11-12', quantity: '1000000000000000000', unit: 'oz' }
		]);
		savePriceLink(test.db, gold, null);
		savePriceLink(test.db, gold, { ...link, quantity: quantity(units(2)) });
		expect(getPriceLink(test.db, gold)!.changes).toEqual([]);
	});

	it('editing the asset keeps the entries', () => {
		change('2026-11-12', 1);
		savePriceLink(test.db, gold, { ...link, premiumBp: 100 });
		expect(getPriceLink(test.db, gold)!.changes).toHaveLength(1);
		expect(linkedValues(test.db, TODAY).get(gold)?.valueCents).toBe(666_600);
	});
});
