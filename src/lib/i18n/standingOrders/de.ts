export const de = {
	ended: 'beendet',

	// Messages
	endBeforeStart: 'Das Ende liegt vor dem Start.',

	// Pages
	booked: 'Gebucht',
	skipped: 'Übersprungen',
	add: 'Dauerauftrag anlegen',
	fixedCosts: 'Fixkosten',
	fixedCostsMonthly: 'Fixkosten im Monat,',
	waiting: 'Warten auf Bestätigung',
	waitingHint: 'Tipp auf eine Buchung, um sie zu buchen oder zu überspringen.',
	dueOn: (day: string) => `fällig am ${day}`,
	skip: 'Überspringen',
	empty: 'Noch keine Daueraufträge',
	emptyHint:
		'Trag ein, was regelmäßig kommt oder geht – Miete, Gehalt, Abos, Sparrate. Die App bucht es dann am Fälligkeitstag von selbst.',
	all: 'Alle Daueraufträge',
	subscription: 'Abo',
	fixedByCategory: 'Fixkosten nach Kategorie',
	cancelBy: (day: string) => `kündigen bis ${day}`,
	bookNow: 'Jetzt buchen',
	one: 'Dauerauftrag',
	new: 'Neuer Dauerauftrag',
	delete: 'Dauerauftrag löschen',
	amountHint:
		'Änderst du den Betrag hier, gilt er ab heute. Schon gebuchte Buchungen bleiben, wie sie sind.',
	plannedFrom: (day: string) => `Ab ${day}`,
	changeLater: 'Betrag später ändern',
	pastHint: 'Liegt das erste Datum zurück, werden die Buchungen seitdem nachgeholt.',
	howOften: 'Wie oft',
	firstOn: 'Erste Buchung ab',
	dayOfMonth: 'Tag im Monat',
	lastDayHint: '31 bedeutet: immer am letzten Tag des Monats.',
	isSubscription: 'Das ist ein Abo',
	cancelUntil: 'Kündigen bis',
	cancelHint: 'Die Übersicht erinnert dich rechtzeitig daran.',
	active: 'Aktiv',
	deleteAsk: 'Dauerauftrag löschen?',
	deleteHint: 'Bereits gebuchte Buchungen bleiben erhalten.'
};
