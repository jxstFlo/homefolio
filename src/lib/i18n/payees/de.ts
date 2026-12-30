export const de = {
	chooseTwo: 'Bitte mindestens zwei Empfänger auswählen.',
	merged: (bookings: string | number) => `Zusammengeführt – ${bookings} geändert`,
	empty: 'Noch keine Empfänger',
	emptyHint:
		'Sobald du Buchungen mit Empfänger erfasst, stehen sie hier – mit der Anzahl der Buchungen.',
	all: 'Alle Empfänger',
	hint: 'Tippe zwei oder mehr Schreibweisen desselben Empfängers an (z. B. „McDonalds“ und „McDonald’s“) und führe sie zusammen. Alle betroffenen Buchungen bekommen dann denselben Namen.',
	choosePair: 'Zwei Empfänger auswählen',
	merge: (count: string | number) => `${count} zusammenführen`,
	whichName: 'Welcher Name soll bleiben?',
	getThisName: (bookings: string) => `${bookings} bekommen diesen Namen.`
};
