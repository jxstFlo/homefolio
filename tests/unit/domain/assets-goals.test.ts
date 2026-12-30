import { describe, expect, it } from 'vitest';
import { transactionsCsv } from '../../../src/lib/domain/export.ts';
import { goalStatus, monthlyRate } from '../../../src/lib/domain/goals.ts';
import { dailyBalances } from '../../../src/lib/domain/networth.ts';
import { cents } from '../../../src/lib/money/index.ts';

describe('valuations in the daily history', () => {
	const car = { id: 'auto', openingDate: '2026-01-01', openingBalanceCents: cents(1_500_000) };
	const loan = { id: 'kredit', openingDate: '2026-01-01', openingBalanceCents: cents(-1_000_000) };

	it('an asset keeps its value until it is revalued', () => {
		const values = dailyBalances([car], [], '2026-01-05', [
			{ accountId: 'auto', date: '2026-01-03', valueCents: cents(1_400_000) }
		]);
		expect(values.map((v) => v.valueCents)).toEqual([
			1_500_000, 1_500_000, 1_400_000, 1_400_000, 1_400_000
		]);
	});

	it('a loan follows repayments after the last entered remaining debt', () => {
		const values = dailyBalances(
			[loan],
			[
				{ accountId: 'kredit', date: '2026-01-02', amountCents: cents(30_000) },
				{ accountId: 'kredit', date: '2026-01-05', amountCents: cents(30_000) }
			],
			'2026-01-05',
			[{ accountId: 'kredit', date: '2026-01-03', valueCents: cents(-965_000) }]
		);
		// −10.000 → +300 repayment → statement says −9.650 → … → +300 repayment
		expect(values.map((v) => v.valueCents)).toEqual([
			-1_000_000, -970_000, -965_000, -965_000, -935_000
		]);
	});

	it('a valuation on the same day wins over bookings of that day', () => {
		const values = dailyBalances(
			[loan],
			[{ accountId: 'kredit', date: '2026-01-02', amountCents: cents(30_000) }],
			'2026-01-02',
			[{ accountId: 'kredit', date: '2026-01-02', valueCents: cents(-960_000) }]
		);
		expect(values.at(-1)?.valueCents).toBe(-960_000);
	});
});

describe('monthlyRate', () => {
	const point = (date: string, value: number) => ({ date, valueCents: cents(value) });

	it('averages the change of the last 90 days per month', () => {
		// +1.500 € in 90 days → 500 € per 30 days
		const series = [
			point('2026-05-01', 100_000),
			point('2026-08-16', 800_000),
			point('2026-11-14', 950_000)
		];
		expect(monthlyRate(series, '2026-11-14')).toBe(50_000);
	});

	it('uses the available span when the history is shorter', () => {
		// +200 € in 20 days → 300 € per 30 days
		expect(
			monthlyRate([point('2026-10-25', 100_000), point('2026-11-14', 120_000)], '2026-11-14')
		).toBe(30_000);
	});

	it('can be negative', () => {
		expect(
			monthlyRate([point('2026-08-16', 500_000), point('2026-11-14', 410_000)], '2026-11-14')
		).toBe(-30_000);
	});

	it('needs at least two weeks of history', () => {
		expect(
			monthlyRate([point('2026-11-10', 100_000), point('2026-11-14', 120_000)], '2026-11-14')
		).toBeNull();
		expect(monthlyRate([], '2026-11-14')).toBeNull();
	});
});

describe('goalStatus', () => {
	const base = { today: '2026-11-14', targetDate: null as string | null };

	it('shows progress and a forecast at the current rate', () => {
		// 6.500 € of 10.000 € · 500 € per month → 3.500 € left → 7 months → 14.06.2027
		expect(
			goalStatus({
				...base,
				currentCents: cents(650_000),
				targetCents: cents(1_000_000),
				monthlyRateCents: cents(50_000)
			})
		).toEqual({
			progressBp: 6_500,
			remainingCents: 350_000,
			reached: false,
			monthsNeeded: 7,
			expectedDate: '2027-06-14',
			requiredMonthlyCents: null,
			onTrack: null
		});
	});

	it('rounds the months up', () => {
		// 3.600 € left at 500 € → 7,2 → 8 months
		expect(
			goalStatus({
				...base,
				currentCents: cents(640_000),
				targetCents: cents(1_000_000),
				monthlyRateCents: cents(50_000)
			}).monthsNeeded
		).toBe(8);
	});

	it('compares with a target date', () => {
		// 3.500 € left, 300 days until 10.09.2027 → 350 € per 30 days needed
		const input = {
			today: '2026-11-14',
			targetDate: '2027-09-10',
			currentCents: cents(650_000),
			targetCents: cents(1_000_000)
		};
		expect(goalStatus({ ...input, monthlyRateCents: cents(50_000) })).toMatchObject({
			requiredMonthlyCents: 35_000,
			onTrack: true
		});
		expect(goalStatus({ ...input, monthlyRateCents: cents(20_000) })).toMatchObject({
			requiredMonthlyCents: 35_000,
			onTrack: false
		});
		expect(goalStatus({ ...input, monthlyRateCents: null })).toMatchObject({
			requiredMonthlyCents: 35_000,
			onTrack: null
		});
	});

	it('gives no forecast without a positive rate', () => {
		const status = goalStatus({
			...base,
			currentCents: cents(100_000),
			targetCents: cents(1_000_000),
			monthlyRateCents: cents(-5_000)
		});
		expect(status.monthsNeeded).toBeNull();
		expect(status.expectedDate).toBeNull();
	});

	it('is reached when the value is at or above the target', () => {
		expect(
			goalStatus({
				...base,
				currentCents: cents(1_050_000),
				targetCents: cents(1_000_000),
				monthlyRateCents: null
			})
		).toMatchObject({
			progressBp: 10_500,
			remainingCents: 0,
			reached: true,
			monthsNeeded: 0,
			onTrack: true
		});
	});

	it('is behind when the date has passed', () => {
		expect(
			goalStatus({
				today: '2026-11-14',
				targetDate: '2026-10-01',
				currentCents: cents(1),
				targetCents: cents(100),
				monthlyRateCents: cents(50)
			}).onTrack
		).toBe(false);
	});

	it('never shows negative progress for debts', () => {
		expect(
			goalStatus({
				...base,
				currentCents: cents(-50_000),
				targetCents: cents(100_000),
				monthlyRateCents: null
			}).progressBp
		).toBe(0);
	});
});

describe('transactionsCsv', () => {
	it('writes semicolon CSV with German dates and amounts', () => {
		const csv = transactionsCsv([
			{
				date: '2026-11-14',
				account: 'Giro',
				type: 'expense',
				amountCents: cents(-123_456),
				category: 'Wohnen › Miete',
				payee: 'Vermieter',
				note: null,
				tags: ['fix']
			},
			{
				date: '2026-11-01',
				account: 'Giro',
				type: 'income',
				amountCents: cents(250_000),
				category: 'Gehalt',
				payee: 'Firma "Muster"; GmbH',
				note: 'Zeile 1\nZeile 2',
				tags: []
			}
		]);
		expect(csv.charCodeAt(0)).toBe(0xfeff);
		expect(csv.slice(1).split('\r\n')).toEqual([
			'Datum;Konto;Art;Betrag;Kategorie;Empfänger;Notiz;Tags',
			'14.11.2026;Giro;Ausgabe;-1234,56;Wohnen › Miete;Vermieter;;fix',
			'01.11.2026;Giro;Einnahme;2500,00;Gehalt;"Firma ""Muster""; GmbH";"Zeile 1\nZeile 2";',
			''
		]);
	});

	it('defuses text that a spreadsheet would run as a formula', () => {
		const csv = transactionsCsv([
			{
				date: '2026-11-14',
				account: 'Giro',
				type: 'expense',
				amountCents: cents(-100),
				category: null,
				payee: '=SUMME(A1:A9)',
				note: '@x',
				tags: []
			}
		]);
		expect(csv).toContain(";'=SUMME(A1:A9);'@x;");
		// negative amounts stay numbers
		expect(csv).toContain(';-1,00;');
	});
});
