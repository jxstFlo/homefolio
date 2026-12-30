export const de = {
	fetchOff: 'Kursabruf ist in den Einstellungen abgeschaltet',

	// Fetching prices and fund data
	fundsOff: 'Anbieterdaten sind in den Einstellungen abgeschaltet',
	moved: (provider: string | number, status: string | number) =>
		`${provider} hat die Adresse geändert (HTTP ${status})`,
	down: (provider: string | number, status: string | number) =>
		`${provider} ist gerade gestört (HTTP ${status})`,
	refused: (provider: string | number, status: string | number) =>
		`${provider} hat die Anfrage abgelehnt (HTTP ${status})`,
	tooLarge: 'Die Antwort ist zu groß',
	noProvider: (count: string | number) => `${count} ohne passenden Anbieter`,
	pricesSaved: (prices: string | number, securities: string | number) =>
		`${prices} Kurse für ${securities} Wertpapiere gespeichert`,
	noForeignCurrencies: 'Keine Fremdwährungen – nichts zu tun',
	ratesSavedDays: (rates: string | number, days: string | number) =>
		`${rates} Wechselkurse der letzten ${days} Tage gespeichert`,
	ratesSaved: (rates: string | number, day: string | number) =>
		`${rates} Wechselkurse vom ${day} gespeichert`
};
