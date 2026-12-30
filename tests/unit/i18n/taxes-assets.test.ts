import { describe, expect, it } from 'vitest';
import { ASSET_UNIT_LABELS, METALS, unitShort } from '../../../src/lib/domain/asset-price.ts';
import { TAX_CLASS_LABELS } from '../../../src/lib/domain/tax-rules.ts';
import { t as assets } from '../../../src/lib/i18n/assets/index.ts';
import { t as taxes } from '../../../src/lib/i18n/taxes/index.ts';
import { cents, formatCents } from '../../../src/lib/money/index.ts';
import { inLanguage } from '../../../src/lib/server/language.ts';
import { amountParts } from '../../../src/lib/ui/amount-text.ts';
import { depotStatus } from '../../../src/lib/ui/tax-text.ts';

const both = <T>(task: () => T) => [inLanguage('de', task), inLanguage('en', task)];

describe('taxes and assets in both languages', () => {
	it('tables of labels follow the language of the moment', () => {
		expect(both(() => TAX_CLASS_LABELS.equity_fund)).toEqual(['Aktienfonds', 'Equity fund']);
		expect(both(() => METALS.silver.label)).toEqual(['Silber', 'Silver']);
		expect(both(() => ASSET_UNIT_LABELS.oz)).toEqual(['Unze', 'Ounce']);
		expect(both(() => [unitShort('oz', false), unitShort('oz'), unitShort('g')])).toEqual([
			['Unze', 'Unzen', 'g'],
			['ounce', 'ounces', 'g']
		]);
		expect(both(() => [unitShort('piece', false), unitShort('piece')])).toEqual([
			['Stück', 'Stück'],
			['unit', 'units']
		]);
		expect(both(() => assets.pricePer(ASSET_UNIT_LABELS.oz))).toEqual([
			'Preis je Unze',
			'Price per ounce'
		]);
	});

	it('says whether there is enough money for the tax', () => {
		const status = (balance: number) => () =>
			depotStatus({
				amountCents: cents(20_000),
				taxCents: cents(5_000),
				settlement: { name: 'Giro', balanceCents: cents(balance) }
			});
		expect(both(status(3_750))).toEqual([
			'Auf „Giro“ fehlen dafür 12,50\u00a0€',
			'“Giro” is €12.50 short for this'
		]);
		expect(both(status(5_000))).toEqual(['Auf „Giro“ liegt genug Geld', '“Giro” has enough money']);
	});

	it('privacy mode hides the amounts in the sentences, but no percentage and no year', () => {
		const amount = () => formatCents(cents(123_456));
		const sentences: (() => string)[] = [
			() => taxes.depot.short('Giro', amount()),
			() => taxes.overview.allowancesSum(amount(), amount()),
			() => taxes.overview.allowancesTooMuch(amount(), amount()),
			() => taxes.overview.used(amount(), amount()),
			() => taxes.overview.afterTax(amount()),
			() => taxes.allowance.hint(2026, amount()),
			() => taxes.advance.allowanceIs(amount()),
			() => taxes.advance.prices('12', amount(), amount())
		];
		for (const language of ['de', 'en'] as const)
			for (const sentence of sentences)
				inLanguage(language, () => {
					const parts = amountParts(sentence());
					const readable = parts.filter((part) => !part.amount).map((part) => part.text);
					expect(readable.join(''), sentence()).not.toMatch(/234|12/);
				});
		for (const text of both(() => taxes.advance.partTaxFree(TAX_CLASS_LABELS.equity_fund, 30)))
			expect(amountParts(text)).toEqual([{ text, amount: false }]);
	});
});
