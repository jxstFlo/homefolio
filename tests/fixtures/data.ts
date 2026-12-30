import type { Db } from '../../src/lib/db/client.ts';
import { categories } from '../../src/lib/db/schema.ts';
import { cents } from '../../src/lib/money/index.ts';
import { createAccount, createBank } from '../../src/lib/server/services/accounts.ts';
import { seedDefaultCategories } from '../../src/lib/server/services/categories.ts';

/**
 * Invented household for tests: one bank with a checking and a savings account, cash,
 * and the default categories.
 */
export function createHousehold(db: Db) {
	seedDefaultCategories(db);
	const bank = createBank(db, { name: 'Musterbank', short: 'MB', color: '#2f55d4' });
	const giro = createAccount(db, {
		name: 'Giro',
		bankId: bank,
		type: 'checking',
		openingBalanceCents: cents(100_000), // 1.000,00 €
		openingDate: '2026-01-01',
		includeInNetWorth: true
	});
	const savings = createAccount(db, {
		name: 'Tagesgeld',
		bankId: bank,
		type: 'savings',
		openingBalanceCents: cents(500_000), // 5.000,00 €
		openingDate: '2026-01-01',
		includeInNetWorth: true
	});
	const cash = createAccount(db, {
		name: 'Bargeld',
		bankId: null,
		type: 'cash',
		openingBalanceCents: cents(5_000), // 50,00 €
		openingDate: '2026-01-01',
		includeInNetWorth: true
	});
	const all = db.select().from(categories).all();
	const category = (name: string) => {
		const found = all.find((c) => c.name === name);
		if (!found) throw new Error(`No category ${name}`);
		return found.id;
	};
	return { bank, giro, savings, cash, category };
}
