/** Messages next to the fields of a form when the input cannot be used (src/lib/server/forms.ts). */
export const de = {
	/** What a required text field asks for. */
	missing: {
		name: 'Bitte einen Namen eingeben.',
		bankName: 'Bitte den Namen deiner Bank eingeben.',
		accountName: 'Bitte einen Namen für das Konto eingeben.'
	},
	tooLong: (max: number) => `Höchstens ${max} Zeichen.`,
	choose: 'Bitte auswählen.',
	date: 'Bitte ein gültiges Datum wählen.',
	amount: 'Bitte einen Betrag eingeben, z. B. 12,50.',
	amountTooLarge: 'Höchstens 1 Milliarde Euro.',
	amountNotPositive: 'Der Betrag muss größer als 0 sein.',
	quantity: 'Bitte eine Stückzahl eingeben, z. B. 1,5.',
	price: 'Bitte einen Kurs eingeben, z. B. 123,45.',
	color: 'Bitte eine Farbe wählen.',
	unclear: (whole: string, point: string) =>
		`Meinst du ${whole} oder ${point}? Bitte ohne Zeichen zwischen den Tausendern schreiben.`,
	// Examples inside empty fields
	zero: '0,00',
	egEtf: 'z. B. MSCI World ETF',
	egIsin: 'z. B. IE00B4L5Y983',
	egTicker: 'z. B. EUNL.DE',
	egGoldTicker: 'z. B. 4GLD.DE',
	egAccount: 'z. B. Girokonto',
	egBank: 'z. B. ING',
	egFineness: 'optional, z. B. 999,9',
	egPremium: 'optional, z. B. 3',
	egPrice: 'z. B. 123,45',
	egAmount: 'z. B. 500,00',
	likeStart: 'wie Startdatum',
	egRent: 'z. B. Miete',
	egCoinFee: 'z. B. 0,0005',
	egUnits: 'z. B. 1,5',
	egCoffee: 'z. B. Kaffee',
	egRate: 'z. B. 2,5',
	egNextRate: 'z. B. 1,25'
};
