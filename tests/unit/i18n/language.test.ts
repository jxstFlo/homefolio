import { afterAll, describe, expect, it, vi } from 'vitest';
import {
	formatDate,
	formatDateTime,
	formatDateWeekday,
	formatDayHeading,
	formatDayMonth,
	formatMonth,
	formatMonthShort
} from '../../../src/lib/dates.ts';
import { transactionsCsv } from '../../../src/lib/domain/export.ts';
import { parseWalletAmount } from '../../../src/lib/domain/wallet.ts';
import { formatShare } from '../../../src/lib/domain/rebalancing.ts';
import { formatEuroShort, historyLabels } from '../../../src/lib/charts.ts';
import { mainNavigation, moreTab } from '../../../src/lib/navigation.ts';
import {
	cents,
	evaluateAmount,
	formatCents,
	formatPercentBp,
	formatPrice,
	formatQuantity,
	parseCents,
	parsePrice,
	parseQuantity,
	priceE4,
	quantityInput,
	typeOnPad,
	units
} from '../../../src/lib/money/index.ts';
import {
	zDate,
	zOptionalPrice,
	zOptionalQuantity,
	zPositiveCents,
	zText
} from '../../../src/lib/server/forms.ts';
import { inLanguage, requestLanguage } from '../../../src/lib/server/language.ts';
import { exportTransactionsCsv } from '../../../src/lib/server/services/data-export.ts';
import { createTransaction } from '../../../src/lib/server/services/transactions.ts';
import { getSetting, setSetting } from '../../../src/lib/server/settings.ts';
import { shortcutBooking } from '../../../src/lib/server/shortcut-booking.ts';
import { amountParts } from '../../../src/lib/ui/amount-text.ts';
import { runJob } from '../../../src/jobs/runner.ts';
import { createTestDb } from '../../fixtures/db.ts';

const english = <T>(task: () => T): T => inLanguage('en', task);
const nbsp = '\u00a0';

describe('numbers in English', () => {
	it('use a point for decimals and commas between thousands', () => {
		english(() => {
			expect(formatCents(cents(123_456))).toBe('€1,234.56');
			expect(formatCents(cents(-1_250))).toBe('-€12.50');
			expect(formatCents(cents(1_250), { signed: true })).toBe('+€12.50');
			expect(formatCents(cents(123_456_789), { symbol: false })).toBe('1,234,567.89');
			expect(formatPercentBp(1_234)).toBe('12.34%');
			expect(formatPercentBp(-50, { signed: true })).toBe('-0.50%');
			expect(formatShare(4_678)).toBe('46.8%');
			expect(formatPrice(priceE4(1_234_500))).toBe('€123.45');
			expect(formatPrice(priceE4(1_234_500), 'USD')).toBe(`USD${nbsp}123.45`);
			expect(formatPrice(priceE4(1_234_500), null)).toBe('123.45');
			expect(formatQuantity(units(1_234))).toBe('1,234');
			expect(formatEuroShort(123_456)).toBe('€1,235');
		});
	});

	it('matches the format of the platform', () => {
		const platform = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
		for (const value of [0, 5, 99, 1_250, 123_456, -987_654_321])
			expect(english(() => formatCents(cents(value)))).toBe(platform.format(value / 100));
	});

	it.each([
		['1,234.56', 123_456],
		['1234.56', 123_456],
		['1,234', 123_400],
		['12.50', 1_250],
		['.5', 50],
		['-3.50', -350],
		['€1,234.56', 123_456],
		// the comma key of a German iPhone
		['12,50', 1_250],
		['12,5', 1_250],
		['1,234,567.89', 123_456_789]
	])('reads the amount %s', (input, expected) => {
		expect(english(() => parseCents(input))).toBe(expected);
	});

	it.each(['1.234,56', '1.234', '1,23,456', '1.2.3', '12.', '1.234.567', 'abc'])(
		'refuses %s instead of guessing',
		(input) => {
			expect(english(() => parseCents(input))).toBeNull();
		}
	);

	it('the same text can mean two amounts – the language decides', () => {
		expect(parseQuantity('1.234')).toBe(units(1_234));
		expect(english(() => parseQuantity('1.234'))).toBe(units(1_234) / 1000n);
		expect(english(() => parsePrice('1,234.5'))).toBe(priceE4(12_345_000));
	});

	// "1,234" shares: a German thinks of 1.234, the app would have read 1234
	it('a number that can mean two things is never guessed in English', () => {
		const refused = (input: string) => english(() => [parseQuantity(input), parsePrice(input)]);
		for (const input of ['1,234', '1,237', '12,345', '-1,234', ' 1,234 €'])
			expect(refused(input), input).toEqual([null, null]);
		english(() => {
			expect(parseQuantity('0,125')).toBe(units(1) / 8n);
			expect(parseQuantity('0.125')).toBe(units(1) / 8n);
			expect(parsePrice('0,125')).toBe(priceE4(1_250));
			expect(parseQuantity('1,5')).toBe((units(1) * 3n) / 2n);
			expect(parseQuantity('1,2345')).toBe((units(1) * 12_345n) / 10_000n);
			expect(parseQuantity('1,234.5')).toBe((units(1) * 2_469n) / 2n);
			expect(parseQuantity('1,234,567')).toBe(units(1_234_567));
			expect(zOptionalQuantity.safeParse('1,234').error?.issues[0].message).toBe(
				'Do you mean 1234 or 1.234? Please write it without a comma.'
			);
			expect(zOptionalPrice.safeParse('x').error?.issues[0].message).toBe(
				'Please enter a price, e.g. 123.45.'
			);
			// an amount has two decimals at most, so here only 1234 is possible
			expect(parseCents('1,234')).toBe(123_400);
			expect(parseCents('0,125')).toBeNull();
		});
		expect(parseQuantity('0.125')).toBe(units(1) / 8n);
	});

	it('what the app writes into a field, it reads back unchanged', () => {
		for (const language of ['de', 'en'] as const)
			inLanguage(language, () => {
				for (const value of [0, 1, 99, 100, 1_234, 100_000, 123_400, 123_456_789, -123_456])
					expect(parseCents(formatCents(cents(value), { symbol: false }))).toBe(value);
				for (const quantity of [1n, 10n ** 15n, 1_234n * 10n ** 18n, 1_234n * 10n ** 15n])
					expect(parseQuantity(quantityInput(quantity as never))).toBe(quantity);
				expect(quantityInput(units(1_234))).toBe(language === 'de' ? '1.234' : '1234');
			});
	});

	it('the calculator uses the sign of the language', () => {
		const type = (keys: string) => [...keys].reduce(typeOnPad, '');
		expect(type('12,505')).toBe('12,50');
		expect(type(',5')).toBe('0,5');
		expect(type('1,,2')).toBe('1,2');
		english(() => {
			expect(type('12.505')).toBe('12.50');
			expect(type('.5')).toBe('0.5');
			expect(typeOnPad('1.25+', '.')).toBe('1.25+0.');
			expect(evaluateAmount('1,000.50 + 2.25')).toBe(100_275);
		});
	});

	it('amounts stay hidden in privacy mode', () => {
		const hidden = (text: string, typed = false) =>
			english(() => amountParts(text, typed))
				.map((part) => (part.amount ? '•' : part.text))
				.join('');
		expect(hidden('€1,234.56 of €2,000 used (61.73%)')).toBe('• of • used (61.73%)');
		expect(hidden('Balance -€1,234.56, then +€12.50.')).toBe('Balance •, then •.');
		expect(hidden('1,234.5 units at €7')).toBe('• at •');
		expect(hidden('1 unit, 3 shares, 0.5 coins')).toBe('•, •, •');
		// names are typed by the user and stay as they are, also written the German way
		expect(hidden('Gold 12 Stück', true)).toBe('Gold •');
		expect(hidden('Notgroschen 10.000 €', true)).toBe('Notgroschen •');
		expect(hidden('Emergency fund 10,000 euros', true)).toBe('Emergency fund •');
		for (const text of ['Bought 3 Dec 2026', '9% church tax', 'S&P 500 EUR Hedged', '3 united'])
			expect(hidden(text)).toBe(text);
	});
});

describe('dates in English', () => {
	it('name the month, so day and month cannot be mixed up', () => {
		english(() => {
			expect(formatDate('2026-04-03')).toBe('3 Apr 2026');
			expect(formatDayMonth('2026-04-03')).toBe('3 Apr');
			expect(formatDateWeekday('2026-12-02')).toBe('Wed 2 Dec 2026');
			const short = { shortYear: true, today: '2026-12-29' };
			expect(formatDateWeekday('2026-12-02', short)).toBe('Wed 2 Dec');
			expect(formatDateWeekday('2025-12-02', short)).toBe('Tue 2 Dec 25');
			expect(formatDateTime('2026-11-14T02:00:00.000Z')).toBe('14 Nov 2026, 03:00');
			expect(formatMonth('2026-05')).toBe('May 2026');
			expect(formatMonthShort('2026-10')).toBe('Oct 26');
			expect(formatDayHeading('2026-11-14', '2026-11-14')).toBe('Today');
			expect(formatDayHeading('2026-11-13', '2026-11-14')).toBe('Yesterday');
			expect(formatDayHeading('2026-11-07', '2026-11-14')).toBe('Saturday, 7 Nov 2026');
		});
	});

	it('also below the charts', () => {
		const days = Array.from({ length: 20 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
		expect([...historyLabels(days).values()]).toEqual(['13.12.', '06.12.']);
		expect(english(() => [...historyLabels(days).values()])).toEqual(['13 Dec', '6 Dec']);
	});
});

describe('which language counts', () => {
	it('English unless something else is chosen', async () => {
		const real = await vi.importActual('../../../src/lib/i18n/language.ts');
		expect(real).toMatchObject({ DEFAULT_LANGUAGE: 'en' });
	});

	it('the page keeps its language when the browser translates it', async () => {
		const real = await vi.importActual<typeof import('../../../src/lib/i18n/language.ts')>(
			'../../../src/lib/i18n/language.ts'
		);
		vi.resetModules();
		const page = await vi.importActual<typeof import('../../../src/lib/i18n/language.ts')>(
			'../../../src/lib/i18n/language.ts'
		);
		expect(page).not.toBe(real);
		vi.stubGlobal('document', { documentElement: { lang: 'en', dataset: { language: 'de' } } });
		expect(page.language()).toBe('de');
		vi.unstubAllGlobals();
	});

	it('the setting decides', () => {
		const { db, cleanup } = createTestDb();
		expect(getSetting(db, 'language')).toBe('de');
		expect(formatCents(cents(123_456))).toBe(`1.234,56${nbsp}€`);
		setSetting(db, 'language', 'en');
		expect(getSetting(db, 'language')).toBe('en');
		cleanup();
	});

	it('requests at the same time do not disturb each other', async () => {
		const wait = () => new Promise((resolve) => setTimeout(resolve, 5));
		const show = async () => {
			const before = formatCents(cents(150));
			await wait();
			return [before, formatCents(cents(150)), mainNavigation[0].label];
		};
		const [de, en] = await Promise.all([inLanguage('de', show), inLanguage('en', show)]);
		expect(de).toEqual([`1,50${nbsp}€`, `1,50${nbsp}€`, 'Übersicht']);
		expect(en).toEqual(['€1.50', '€1.50', 'Overview']);
	});

	it('input is read in the language of the page it was typed on', () => {
		const cookies = (value?: string) => ({ get: () => value }) as never;
		const post = (cookie: string | undefined, setting: 'de' | 'en', path = '/konten/neu') =>
			requestLanguage('POST', path, cookies(cookie), setting);
		expect(post('en', 'de')).toBe('en');
		expect(post('de', 'en')).toBe('de');
		// a page from before there were two languages says nothing, and it was German
		expect(post(undefined, 'en')).toBe('de');
		expect(post('fr', 'en')).toBe('de');
		// shortcuts of the iPhone never say anything, their answers follow the settings
		expect(post(undefined, 'en', '/api/kurzbefehl/buchung')).toBe('en');
		// pages always come in the chosen language, whatever an older page left behind
		expect(requestLanguage('GET', '/konten', cookies('en'), 'de')).toBe('de');
	});

	it('names and messages follow, also those that were set up at the start', () => {
		const schema = zText('name', 5);
		const message = (value: string) => schema.safeParse(value).error?.issues[0].message;
		expect(message('')).toBe('Bitte einen Namen eingeben.');
		english(() => {
			expect(message('')).toBe('Please enter a name.');
			expect(message('123456')).toBe('5 characters at most.');
			expect(zDate.safeParse('0202-12-24').error?.issues[0].message).toMatch(/check the year/);
			expect(zPositiveCents.safeParse('0').error?.issues[0].message).toMatch(/greater than 0/);
			expect(moreTab.label).toBe('More');
		});
	});

	it('jobs without a page use the language from the settings', async () => {
		const { db, cleanup } = createTestDb();
		setSetting(db, 'language', 'en');
		const run = await runJob(db, 'notify:run', () => formatCents(cents(1_250)));
		expect(run.message).toBe('€12.50');
		cleanup();
	});
});

describe('files and other programs do not depend on the language', () => {
	const { db, cleanup } = createTestDb();
	afterAll(cleanup);
	const account = '01a2a576-0e65-7a48-b2da-de1a4ad8e7d4';
	db.$client
		.prepare(
			`INSERT INTO accounts (id, name, type, opening_balance_cents, opening_date)
			 VALUES (?, 'Giro', 'checking', 0, '2026-01-01')`
		)
		.run(account);

	it('the CSV file stays German', () => {
		createTransaction(db, {
			type: 'expense',
			accountId: account,
			date: '2026-12-24',
			amountCents: cents(123_456),
			categoryId: null,
			payee: 'Laden',
			note: null
		});
		const german = exportTransactionsCsv(db);
		expect(german).toContain('24.12.2026;Giro;Ausgabe;-1234,56;');
		expect(english(() => exportTransactionsCsv(db))).toBe(german);
		expect(transactionsCsv([])).toContain('Datum;Konto;Art;Betrag');
	});

	it('payments and shortcuts from the iPhone mean the same amount', () => {
		for (const text of ['12,50 €', '€12.50', '1.234,56 €', '€1,234.56', '1.234'])
			expect(english(() => parseWalletAmount(text))).toEqual(parseWalletAmount(text));
		for (const betrag of ['12,50', '1.234,56', '1.234', 12.5, '3.50']) {
			const german = shortcutBooking(db, { betrag });
			expect(german.ok).toBe(true);
			expect(english(() => shortcutBooking(db, { betrag }))).toEqual(german);
		}
	});
});
