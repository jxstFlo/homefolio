export const de = {
	/** Buttons above a curve; the keys are fixed (also in the address of the page). */
	ranges: { '1M': '1M', '6M': '6M', YTD: 'YTD', '1J': '1J', Max: 'Max' },
	/** Nodes of the money flow; a category name may appear on both sides. */
	flowHub: 'Verfügbar',
	flowSaved: 'Gespart',
	flowFromSavings: 'Aus Erspartem',
	incomeSuffix: ' (Einnahme)',
	changeSince: (percent: string, day: string) => `${percent} seit ${day}`,
	noIncome: 'keine Einnahmen',
	historyPeriod: 'Zeitraum des Verlaufs',

	// Page
	month: 'Monat',
	year: 'Jahr',
	changePeriod: 'Zeitraum wechseln',
	back: 'Zurück',
	summary: 'Zusammenfassung',
	spent: 'ausgegeben',
	received: 'eingegangen',
	balance: 'Saldo',
	empty: 'Noch nichts auszuwerten',
	emptyHint:
		'Sobald du Einnahmen und Ausgaben erfasst hast, siehst du hier, wofür dein Geld draufgeht.',
	byCategory: 'Ausgaben nach Kategorie',
	noExpenses: 'In diesem Zeitraum gibt es keine Ausgaben.',
	byCategoryRing: 'Ausgaben nach Kategorie als Ringdiagramm',
	incomeAndExpenses: 'Einnahmen und Ausgaben',
	last12Months: 'Die letzten 12 Monate.',
	incomeAndExpensesMonthly: 'Einnahmen und Ausgaben pro Monat',
	flow: 'Geldfluss',
	flowHint: 'Von den Einnahmen in die Kategorien – und was übrig bleibt.',
	noBookings: 'In diesem Zeitraum gibt es keine Buchungen.',
	flowLabel: 'Geldfluss von Einnahmen zu Ausgaben',
	savingsRateHint: 'Anteil der Einnahmen, der nicht ausgegeben wurde.',
	savingsRateMonthly: 'Sparquote pro Monat',
	trend: 'Verlauf einer Kategorie',
	trendOf: (name: string | number) => `Verlauf der Kategorie ${name}`,
	show: 'Anzeigen'
};
