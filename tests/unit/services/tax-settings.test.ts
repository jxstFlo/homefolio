import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cents } from '../../../src/lib/money/index.ts';
import { createBank, deleteBank } from '../../../src/lib/server/services/accounts.ts';
import { exportAllJson } from '../../../src/lib/server/services/data-export.ts';
import {
	createSecurity,
	getSecurity,
	updateSecurity,
	type SecurityInput
} from '../../../src/lib/server/services/portfolio.ts';
import {
	bankTaxYear,
	readTaxSettings,
	saveBankTaxYear,
	saveTaxBasics
} from '../../../src/lib/server/services/tax-settings.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
let bank: string;

beforeEach(() => {
	test = createTestDb();
	bank = createBank(test.db, { name: 'Testbank', short: null, color: null });
});
afterEach(() => test.cleanup());

const save = (year: number, allowance: number, other = 0) =>
	saveBankTaxYear(test.db, bank, year, {
		allowanceCents: cents(allowance),
		otherIncomeCents: cents(other)
	});

describe('Freistellungsauftrag', () => {
	it('applies from its year on until a new one is entered', () => {
		save(2026, 80_000);
		expect(bankTaxYear(test.db, bank, 2025).allowanceCents).toBe(0);
		expect(bankTaxYear(test.db, bank, 2026).allowanceCents).toBe(80_000);
		expect(bankTaxYear(test.db, bank, 2028).allowanceCents).toBe(80_000);
		save(2027, 50_000);
		expect(bankTaxYear(test.db, bank, 2026).allowanceCents).toBe(80_000);
		expect(bankTaxYear(test.db, bank, 2028)).toMatchObject({
			allowanceCents: 50_000,
			allowanceSince: 2027
		});
	});

	it('can be ended with 0', () => {
		save(2026, 80_000);
		save(2027, 0);
		expect(bankTaxYear(test.db, bank, 2027).allowanceCents).toBe(0);
		expect(bankTaxYear(test.db, bank, 2026).allowanceCents).toBe(80_000);
	});

	it('follows a later correction of the year before when only the other income was saved', () => {
		save(2026, 80_000);
		save(2027, 80_000, 12_345);
		save(2026, 60_000);
		expect(bankTaxYear(test.db, bank, 2027)).toEqual({
			allowanceCents: 60_000,
			allowanceSince: 2026,
			otherIncomeCents: 12_345
		});
		// the other income belongs to its year only
		expect(bankTaxYear(test.db, bank, 2028).otherIncomeCents).toBe(0);
	});

	it('disappears with the bank and is part of the export', () => {
		save(2026, 80_000);
		expect(JSON.parse(exportAllJson(test.db, 'test')).tables.bank_tax_years).toHaveLength(1);
		deleteBank(test.db, bank);
		expect(JSON.parse(exportAllJson(test.db, 'test')).tables.bank_tax_years).toHaveLength(0);
	});
});

describe('church tax and Basiszins', () => {
	it('are off by default and can be entered and removed', () => {
		expect(readTaxSettings(test.db)).toMatchObject({ churchRate: 0, ownBaseRates: {} });
		saveTaxBasics(test.db, { churchRate: 9, baseRate: { year: 2027, rateBp: 349 } });
		expect(readTaxSettings(test.db)).toMatchObject({ churchRate: 9, ownBaseRates: { 2027: 349 } });
		saveTaxBasics(test.db, { churchRate: 8 });
		expect(readTaxSettings(test.db).ownBaseRates).toEqual({ 2027: 349 });
		saveTaxBasics(test.db, { churchRate: 0, baseRate: { year: 2027, rateBp: null } });
		expect(readTaxSettings(test.db)).toMatchObject({ churchRate: 0, ownBaseRates: {} });
	});
});

describe('tax class of a security', () => {
	const input: SecurityInput = {
		name: 'Misch ETF',
		isin: null,
		symbol: null,
		kind: 'etf',
		currency: 'EUR',
		priceFetch: false
	};

	it('is a suggestion until chosen and falls back when the kind no longer fits', () => {
		const id = createSecurity(test.db, input);
		expect(readTaxSettings(test.db).taxClass(id)).toBeNull();
		updateSecurity(test.db, id, { ...input, taxClass: 'mixed_fund' });
		expect(readTaxSettings(test.db).taxClass(id)).toBe('mixed_fund');
		// saving without the field keeps it
		updateSecurity(test.db, id, input);
		expect(getSecurity(test.db, id)?.taxClass).toBe('mixed_fund');
		updateSecurity(test.db, id, { ...input, kind: 'stock', taxClass: 'mixed_fund' });
		expect(getSecurity(test.db, id)?.taxClass).toBeNull();
	});
});
