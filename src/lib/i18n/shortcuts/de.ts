export const de = {
	badKey: 'Zugangsschlüssel fehlt oder ist ungültig.',
	unreadable: 'Die Anfrage konnte nicht gelesen werden.',
	notBooked: 'Nicht gebucht.',
	booked: (kind: string, amount: string, details: string) =>
		`${kind} ${amount}${details && ` (${details})`} gebucht.`,
	amountMissing: 'Bitte einen Betrag angeben.',
	noAmount: (text: string) => `„${text}“ ist kein Betrag. Beispiel: 12,50`,
	noSuchAccount: (name: string) => `Konto „${name}“ gibt es nicht.`,
	accountFirst: 'Leg zuerst ein Konto in der App an.',
	noSuchCategory: (name: string) => `Kategorie „${name}“ gibt es nicht.`,

	// Payments with the phone
	noList:
		'Es kam keine Zahlungsliste an. Prüf im Kurzbefehl das Feld „zahlungen“ und den Text mit den Strichpunkten.',
	paymentBooked: (amount: string, details: string) => `${amount} gebucht (${details}).`,
	paymentsBooked: (count: number, total: string) =>
		`${count} Zahlungen gebucht, zusammen ${total}.`,
	oneOpen: '1 Zahlung ist noch nicht gebucht. Bitte in der App unter Buchungen prüfen.',
	open: (count: number) =>
		`${count} Zahlungen sind noch nicht gebucht. Bitte in der App unter Buchungen prüfen.`,
	nothingNew: 'Keine neuen Zahlungen.'
};
