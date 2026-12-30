import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { snapshotsJob } from '../../../src/jobs/snapshots-daily.ts';
import { snapshots } from '../../../src/lib/db/schema.ts';
import { cents } from '../../../src/lib/money/index.ts';
import { areSnapshotsDirty } from '../../../src/lib/server/services/dirty.ts';
import { monthOverview, periodReport } from '../../../src/lib/server/services/reports.ts';
import {
	ensureSnapshots,
	netWorthSeries,
	rebuildSnapshots
} from '../../../src/lib/server/services/snapshots.ts';
import { createTransaction } from '../../../src/lib/server/services/transactions.ts';
import { createAccount } from '../../../src/lib/server/services/accounts.ts';
import { createHousehold } from '../../fixtures/data.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
let h: ReturnType<typeof createHousehold>;
beforeEach(() => {
	test = createTestDb();
	h = createHousehold(test.db);
});
afterEach(() => test.cleanup());

const spend = (date: string, amount: number, category: string) =>
	createTransaction(test.db, {
		type: 'expense',
		accountId: h.giro,
		date,
		amountCents: cents(amount),
		categoryId: h.category(category)
	});
const earn = (date: string, amount: number) =>
	createTransaction(test.db, {
		type: 'income',
		accountId: h.giro,
		date,
		amountCents: cents(amount),
		categoryId: h.category('Gehalt')
	});

describe('net worth history', () => {
	it('stores the value of every account for every day', () => {
		spend('2026-01-03', 10_000, 'Lebensmittel');
		createTransaction(test.db, {
			type: 'transfer',
			accountId: h.giro,
			toAccountId: h.savings,
			date: '2026-01-04',
			amountCents: cents(20_000)
		});
		rebuildSnapshots(test.db, '2026-01-05');

		// 3 accounts × 5 days
		expect(test.db.select().from(snapshots).all()).toHaveLength(15);
		// opening: 1.000 + 5.000 + 50 = 6.050 € · −100 € on the 3rd · the transfer changes nothing
		expect(netWorthSeries(test.db)).toEqual([
			{ date: '2026-01-01', valueCents: 605_000 },
			{ date: '2026-01-02', valueCents: 605_000 },
			{ date: '2026-01-03', valueCents: 595_000 },
			{ date: '2026-01-04', valueCents: 595_000 },
			{ date: '2026-01-05', valueCents: 595_000 }
		]);
	});

	it('leaves out accounts that do not count towards the net worth', () => {
		createAccount(test.db, {
			name: 'Kinderkonto',
			bankId: null,
			type: 'savings',
			openingBalanceCents: cents(99_900),
			openingDate: '2026-01-01',
			includeInNetWorth: false
		});
		rebuildSnapshots(test.db, '2026-01-01');
		expect(netWorthSeries(test.db)).toEqual([{ date: '2026-01-01', valueCents: 605_000 }]);
	});

	it('is rebuilt after changes and reflects corrections of old bookings', () => {
		ensureSnapshots(test.db, '2026-01-03');
		expect(areSnapshotsDirty()).toBe(false);
		expect(netWorthSeries(test.db).at(-1)).toEqual({ date: '2026-01-03', valueCents: 605_000 });

		spend('2026-01-02', 5_000, 'Freizeit');
		expect(areSnapshotsDirty()).toBe(true);
		ensureSnapshots(test.db, '2026-01-03');
		expect(netWorthSeries(test.db).map((p) => p.valueCents)).toEqual([605_000, 600_000, 600_000]);
	});

	it('is extended when a new day begins', () => {
		ensureSnapshots(test.db, '2026-01-02');
		ensureSnapshots(test.db, '2026-01-04');
		expect(netWorthSeries(test.db)).toHaveLength(4);
	});

	it('runs as a job', () => {
		expect(snapshotsJob(test.db, '2026-01-02')).toBe('6 Tageswerte gespeichert');
	});
});

describe('reports', () => {
	beforeEach(() => {
		earn('2026-11-01', 300_000);
		spend('2026-11-01', 90_000, 'Miete');
		spend('2026-11-05', 42_000, 'Lebensmittel');
		spend('2026-10-07', 30_000, 'Lebensmittel');
		earn('2026-10-01', 300_000);
	});

	it('summarizes a month for the dashboard', () => {
		// 3.000 € income, 1.320 € expenses → 1.680 € saved → 56 %
		expect(monthOverview(test.db, '2026-11')).toEqual({
			incomeCents: 300_000,
			expenseCents: 132_000,
			balanceCents: 168_000,
			savingsRateBp: 5_600
		});
	});

	it('builds the period report with twelve trend months', () => {
		const report = periodReport(test.db, '2026-11-01', '2026-11-30', h.category('Lebensmittel'));
		expect(report.expenses.map((s) => [s.name, s.totalCents])).toEqual([
			['Wohnen', 90_000],
			['Lebensmittel', 42_000]
		]);
		expect(report.months).toHaveLength(12);
		expect(report.months[0].month).toBe('2025-12');
		expect(report.months.at(-1)).toMatchObject({ month: '2026-11', expenseCents: 132_000 });
		expect(report.months.at(-2)).toMatchObject({
			month: '2026-10',
			expenseCents: 30_000,
			savingsRateBp: 9_000
		});
		expect(report.categoryTrend?.months.slice(-2).map((m) => m.totalCents)).toEqual([
			30_000, 42_000
		]);
		expect(report.flow.links.find((l) => l.target === 'Gespart')?.valueCents).toBe(168_000);
	});

	it('covers a whole year', () => {
		const report = periodReport(test.db, '2026-01-01', '2026-12-31', null);
		expect(report.summary).toMatchObject({ incomeCents: 600_000, expenseCents: 162_000 });
		expect(report.categoryTrend).toBeNull();
	});
});
