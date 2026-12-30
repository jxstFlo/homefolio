export const de = {
	fromDay: (day: string) => `ab ${day}:`,

	// Messages
	noPrice: (security: string | number, day: string) =>
		`Sparplan ${security}: kein Kurs vorhanden – bitte beim Wertpapier den Kurs vom ${day} eintragen.`,
	failed: (security: string | number, reason: string | number) => `Sparplan ${security}: ${reason}`,

	// Pages
	oneWaiting: 'Eine Ausführung wartet auf deine Bestätigung.',
	waiting: (count: string | number) => `${count} Ausführungen warten auf deine Bestätigung.`,
	empty: 'Noch keine Sparpläne',
	emptyHint:
		'Ein Sparplan trägt am Fälligkeitstag automatisch einen Kauf ein. Die Stückzahl ergibt sich aus deinem Betrag und dem letzten bekannten Kurs – du kannst sie danach korrigieren.',
	new: 'Neuer Sparplan',
	delete: 'Sparplan löschen',
	amountHint:
		'Änderst du den Betrag hier, gilt er ab heute. Schon gebuchte Käufe bleiben, wie sie sind.',
	amountEach: 'Betrag je Ausführung',
	depot: 'In welches Depot',
	payFrom: 'Abbuchen von',
	noCounter: 'Keine Gegenbuchung',
	unitsHint:
		'Die Stückzahl ergibt sich aus dem Betrag und dem letzten bekannten Kurs. Weicht die echte Abrechnung ab, korrigierst du den Kauf einfach unter „Transaktionen“.',
	firstOn: 'Erste Ausführung ab',
	deleteAsk: 'Sparplan löschen?',
	deleteHint: 'Bereits gebuchte Käufe bleiben erhalten.'
};
