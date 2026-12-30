import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	groupByBank,
	moveItem,
	NO_BANK_KEY,
	noBankIndex,
	orderAccounts
} from '../../../src/lib/domain/accounts.ts';
import { cents } from '../../../src/lib/money/index.ts';
import {
	createAccount,
	createBank,
	listAccounts,
	listBanks,
	noBankPosition,
	reorderAccounts,
	reorderBanks
} from '../../../src/lib/server/services/accounts.ts';
import { dropIndex } from '../../../src/lib/ui/sortable.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

describe('account order', () => {
	const banks = [
		{ id: 'b1', name: 'Sparkasse', sortOrder: 2 },
		{ id: 'b2', name: 'Direktbank', sortOrder: 1 }
	];
	const account = (id: string, bankId: string | null, sortOrder: number, name = id) => ({
		id,
		bankId,
		name,
		sortOrder
	});

	it('banks in their order, accounts in theirs, accounts without bank last', () => {
		const list = [
			account('bar', null, 1),
			account('giro', 'b1', 2),
			account('tagesgeld', 'b2', 1),
			account('kredit', 'b1', 1),
			account('depot', 'b2', 2)
		];
		expect(orderAccounts(banks, list).map((a) => a.id)).toEqual([
			'tagesgeld',
			'depot',
			'kredit',
			'giro',
			'bar'
		]);
	});

	it('"Ohne Bank" at its own place among the banks', () => {
		const list = [account('bar', null, 1), account('giro', 'b1', 1), account('tagesgeld', 'b2', 1)];
		// banks: Direktbank (1), Sparkasse (2); "Ohne Bank" with order 1 → after Direktbank
		expect(noBankIndex(banks, 1)).toBe(1);
		expect(orderAccounts(banks, list, 1).map((a) => a.id)).toEqual(['tagesgeld', 'bar', 'giro']);
		expect(noBankIndex(banks, 0)).toBe(0);
		expect(orderAccounts(banks, list, 0).map((a) => a.id)).toEqual(['bar', 'tagesgeld', 'giro']);
		// not set: last
		expect(noBankIndex(banks, null)).toBe(2);
		expect(orderAccounts(banks, list).map((a) => a.id)).toEqual(['tagesgeld', 'giro', 'bar']);
	});

	it('groups: "Ohne Bank" at the given position', () => {
		const line = (id: string, bankId: string | null, value: number) => ({
			id,
			bankId,
			includeInNetWorth: true,
			valueCents: cents(value)
		});
		const { groups, netWorthCents } = groupByBank(
			[{ id: 'b2' }, { id: 'b1' }],
			[line('giro', 'b1', 1000), line('bar', null, 250), line('tg', 'b2', 5000)],
			0
		);
		expect(groups.map((group) => group.bank?.id ?? 'ohne')).toEqual(['ohne', 'b2', 'b1']);
		expect(groups[0].totalCents).toBe(250);
		expect(netWorthCents).toBe(6250);
	});

	it('same place: alphabetical', () => {
		const list = [account('2', 'b1', 0, 'Zweitkonto'), account('1', 'b1', 0, 'Girokonto')];
		expect(orderAccounts(banks, list).map((a) => a.name)).toEqual(['Girokonto', 'Zweitkonto']);
	});

	it('moves one item', () => {
		expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
		expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
		expect(moveItem(['a', 'b'], 1, 9)).toEqual(['a', 'b']);
		expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
	});

	it('drop index: how many other rows lie above the dragged centre', () => {
		// rows 56 px high, centres at 28, 84, 140, 196
		const centers = [28, 84, 140, 196];
		expect(dropIndex(centers, 0, 28)).toBe(0); // not moved
		expect(dropIndex(centers, 0, 28 + 60)).toBe(1); // past the second row's centre
		expect(dropIndex(centers, 0, 28 + 200)).toBe(3); // to the end
		expect(dropIndex(centers, 3, 196 - 120)).toBe(1);
	});
});

describe('saving the order', () => {
	let test: TestDb;
	beforeEach(() => {
		test = createTestDb();
	});
	afterEach(() => test.cleanup());

	it('the chosen order applies to every list of accounts', () => {
		const db = test.db;
		const a = createBank(db, { name: 'Alpha Bank', short: null, color: null });
		const b = createBank(db, { name: 'Beta Bank', short: null, color: null });
		const open = (name: string, bankId: string | null) =>
			createAccount(db, {
				name,
				bankId,
				type: 'checking',
				openingBalanceCents: cents(0),
				openingDate: '2026-01-01',
				includeInNetWorth: true
			});
		const a1 = open('A Giro', a);
		const a2 = open('A Tagesgeld', a);
		const b1 = open('B Giro', b);
		open('Bargeld', null);
		expect(listAccounts(db).map((x) => x.name)).toEqual([
			'A Giro',
			'A Tagesgeld',
			'B Giro',
			'Bargeld'
		]);

		reorderBanks(db, [b, a]);
		reorderAccounts(db, [a2, a1]);
		expect(listBanks(db).map((x) => x.name)).toEqual(['Beta Bank', 'Alpha Bank']);
		expect(listAccounts(db).map((x) => x.id)).toEqual([b1, a2, a1, expect.any(String)]);
	});

	it('"Ohne Bank" moved and a new bank still goes to the end', () => {
		const db = test.db;
		const a = createBank(db, { name: 'Alpha Bank', short: null, color: null });
		const b = createBank(db, { name: 'Beta Bank', short: null, color: null });
		const open = (name: string, bankId: string | null) =>
			createAccount(db, {
				name,
				bankId,
				type: 'checking',
				openingBalanceCents: cents(0),
				openingDate: '2026-01-01',
				includeInNetWorth: true
			});
		open('A Giro', a);
		open('B Giro', b);
		open('Bargeld', null);

		reorderBanks(db, [NO_BANK_KEY, b, a]);
		expect(listAccounts(db).map((x) => x.name)).toEqual(['Bargeld', 'B Giro', 'A Giro']);
		expect(noBankPosition(db)).toBe(0);

		reorderBanks(db, [b, a, NO_BANK_KEY]);
		const c = createBank(db, { name: 'Neue Bank', short: null, color: null });
		open('C Giro', c);
		expect(listAccounts(db).map((x) => x.name)).toEqual(['B Giro', 'A Giro', 'Bargeld', 'C Giro']);
	});
});
