import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '../../../src/lib/i18n/language.ts';
import { looksGerman } from '../../i18n/scan.ts';

/** Texts that are really the same in both languages. */
const SAME = new Set([
	...['April', 'August', 'September', 'November'],
	...[
		'Budgets',
		'Filter',
		'Insights',
		'Minus',
		'Name',
		'Plus',
		'Rebalancing',
		'Tag',
		'Tags',
		'+ Tag'
	],
	...['Bank', 'Ticker', 'Budget 2', '1M', '6M', 'YTD', 'Max'],
	...['8 (Bitcoin)', 'Coin', 'Index', 'Position', 'Region', 'Rest', 'Split', 'Wallet'],
	// countries
	...[
		'USA',
		'Japan',
		'Portugal',
		'Israel',
		'China',
		'Taiwan',
		'Malaysia',
		'Thailand',
		'Kuwait',
		'Chile',
		'Peru'
	],
	...['Euro', 'Export', 'Indigo', 'Passkey', 'Pink', 'Start', 'Version'],
	...['optional', 'OK'],
	...['Gold', 'Palladium', 'Vorabpauschale', 'Vorabpauschale 2', 'Basiszins 2'],
	'2, Vorabpauschale 2',
	...['Freistellungsauftrag', 'Freistellungsauftrag 2', 'Freistellungsaufträge']
]);

/** Official German tax terms: they are on every form of the bank, so English keeps them and explains. */
const OFFICIAL =
	/Abgeltungsteuer|Baden-Württemberg|Basiszins|Freistellungsauftr[aä]ge?|Kirchensteuer|Sparer-?[Pp]auschbetrag|Teilfreistellung(en)?|Verlust(topf|töpfe)|Verlustverrechnungst(opf|öpfe)|Vorabpauschalen?/g;

type Node = string | ((...args: unknown[]) => string) | { [key: string]: Node };

/** Calls a text with parameters; the values only have to be usable. */
function example(text: (...args: unknown[]) => string): string {
	for (const value of [2, '02']) {
		try {
			return text(...new Array(text.length).fill(value));
		} catch {
			// this parameter is a text, not a number
		}
	}
	throw new Error(`No example value fits: ${text}`);
}

function compare(area: string, de: Node, en: Node | undefined, key: string): string[] {
	const name = `${area}: ${key}`;
	if (en === undefined) return [`${name} – fehlt auf Englisch`];
	if (de === undefined) return [`${name} – fehlt auf Deutsch`];
	if (typeof de !== typeof en) return [`${name} – ist in den Sprachen verschieden aufgebaut`];
	if (typeof de === 'object') {
		const keys = new Set([...Object.keys(de), ...Object.keys(en)]);
		return [...keys].flatMap((child) =>
			compare(area, de[child], (en as typeof de)[child], key ? `${key}.${child}` : child)
		);
	}
	const german = typeof de === 'function' ? example(de) : de;
	const english = typeof en === 'function' ? example(en) : (en as string);
	const problems: string[] = [];
	if (!german.trim()) problems.push(`${name} – ist auf Deutsch leer`);
	if (!english.trim()) problems.push(`${name} – ist auf Englisch leer`);
	if (typeof de === 'function' && typeof en === 'function' && en.length !== de.length)
		problems.push(`${name} – nutzt auf Englisch andere Angaben als auf Deutsch`);
	const edges = (text: string) => `${/^\s/.test(text)}|${/\s$/.test(text)}`;
	if (edges(german) !== edges(english))
		problems.push(`${name} – Leerzeichen am Rand anders als auf Deutsch: „${english}“`);
	if (german === english && SAME.has(german)) return problems;
	if (looksGerman(english.replace(OFFICIAL, '')) && !SAME.has(english))
		problems.push(`${name} – ist noch deutsch: ${english}`);
	else if (german === english) problems.push(`${name} – ist in beiden Sprachen gleich: ${english}`);
	return problems;
}

describe('language files', () => {
	const areas = fs
		.readdirSync('src/lib/i18n', { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name);

	it.each(areas)('%s: every text exists in German and English', async (area) => {
		const files = fs.readdirSync(`src/lib/i18n/${area}`).sort();
		expect(files).toEqual([...LANGUAGES.map((name) => `${name}.ts`), 'index.ts'].sort());
		const { de } = await import(`../../../src/lib/i18n/${area}/de.ts`);
		const { en } = await import(`../../../src/lib/i18n/${area}/en.ts`);
		expect(compare(area, de, en, '')).toEqual([]);
	});

	it('the check notices what is missing', () => {
		const say = (de: Node, en: Node) => compare('x', { a: de }, { a: en }, '');
		expect(compare('x', { a: 'Konto', b: 'Bank' }, { a: 'Account' }, '')).toEqual([
			'x: b – fehlt auf Englisch'
		]);
		expect(compare('x', {}, { a: 'Account' }, '')).toEqual(['x: a – fehlt auf Deutsch']);
		expect(say('Konto', '')).toEqual(['x: a – ist auf Englisch leer']);
		expect(say('Konto', 'Konto')).toEqual(['x: a – ist in beiden Sprachen gleich: Konto']);
		expect(say('Nichts übrig', 'Nichts übrig')[0]).toMatch(/noch deutsch/);
		expect(
			say(
				(n) => `${n} Tage`,
				() => 'days'
			)
		).toEqual(['x: a – nutzt auf Englisch andere Angaben als auf Deutsch']);
		expect(say('Konto', 'Account')).toEqual([]);
	});
});
