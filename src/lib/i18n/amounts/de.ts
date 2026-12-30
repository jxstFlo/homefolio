export const de = {
	// New amounts from a date on (standing orders, savings plans)
	run: 'Ausführung',
	booking: 'Buchung',
	change: 'Betrag ändern',
	new: 'Neuer Betrag',
	all: 'Beträge',
	delete: 'Betrag löschen',
	firstRun: (what: string | number, day: string) =>
		`Die ${what} am ${day} ist die erste mit dem neuen Betrag. Was schon gebucht ist, bleibt, wie es ist.`,
	bookedStays: 'Was schon gebucht ist, bleibt, wie es ist.',
	deleteAsk: 'Betrag löschen?',
	deleteHint: 'Schon gebuchte Buchungen bleiben, wie sie sind.',
	deleted: 'Betrag gelöscht',
	today: 'Betrag heute',
	emptyHint:
		'Wird es teurer oder günstiger? Tippe oben auf „+“ und trag ein, ab wann der neue Betrag gilt.',
	hint: 'Jede Buchung bekommt den Betrag, der an ihrem Tag gilt. Schon gebuchte bleiben, wie sie sind.',
	current: 'Aktueller Betrag',
	first: 'Erster Betrag',
	entryGone: 'Diesen Eintrag gibt es nicht mehr.',
	amountGone: 'Diesen Betrag gibt es nicht mehr.',
	afterFirst: 'Das Datum muss nach der ersten Buchung liegen.',
	alreadyEnded: 'Bis dahin ist schon alles beendet.',
	dayTaken: 'Für diesen Tag gibt es schon einen neuen Betrag.',
	orderNotFound: 'Dauerauftrag nicht gefunden',
	planNotFound: 'Sparplan nicht gefunden',
	notFound: 'Betrag nicht gefunden'
};
