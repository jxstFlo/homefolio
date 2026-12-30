export const de = {
	units: { oz: 'Unze', g: 'Gramm', kg: 'Kilogramm', piece: 'Stück' },
	/** After a number: "1 Unze", "2 Unzen", "3 Stück". */
	short: { ounce: 'Unze', ounces: 'Unzen', piece: 'Stück', pieces: 'Stück' },
	metals: { gold: 'Gold', silver: 'Silber', platinum: 'Platin', palladium: 'Palladium' },
	metalPrice: (metal: string) => `${metal} (Preis je Unze)`,

	// Overview
	cash: 'Konten und Bargeld',
	depots: 'Depots',
	crypto: 'Krypto',
	assets: 'Sachwerte',
	assetsEmpty:
		'Zum Beispiel Auto oder Immobilie – du trägst den Wert von Hand ein und aktualisierst ihn, wann du möchtest.',
	addAsset: 'Sachwert hinzufügen',
	loans: 'Kredite',
	loansEmpty:
		'Trag die Restschuld ein. Tilgst du per Dauerauftrag (Umbuchung auf den Kredit), sinkt sie von selbst.',
	addLoan: 'Kredit hinzufügen',
	composition: 'Zusammensetzung',

	// Goals
	goals: 'Ziele',
	goalsEmpty:
		'Setz dir ein Sparziel – zum Beispiel „Notgroschen 10.000 €“. Die App zeigt dir, wie weit du bist und wann du es bei deiner aktuellen Sparrate erreichst.',
	addGoal: 'Ziel anlegen',
	progressOf: (goal: string) => `${goal} erreicht`,
	reached: 'erreicht',
	/** Around the amount: "bei 200,00 € pro Monat voraussichtlich am 14.11.2026". */
	expectedBefore: 'bei',
	expectedAfter: (date: string) => `pro Monat voraussichtlich am ${date}`,
	noForecast: 'Prognose folgt, sobald zwei Wochen Verlauf vorliegen',
	notGrowing: 'zurzeit wächst der Betrag nicht',
	targetDay: (date: string) => `Ziel ${date}`,
	/** Around the amount: ", nötig 200,00 € pro Monat". */
	neededBefore: ', nötig',
	neededAfter: 'pro Monat',
	goal: 'Ziel',
	newGoal: 'Neues Ziel',
	deleteGoal: 'Ziel löschen',
	deleteGoalAsk: 'Ziel löschen?',
	goalMissing: 'Ziel nicht gefunden',
	goalNameExample: 'z. B. Notgroschen',
	goalAmount: 'Zielbetrag',
	goalAmountExample: 'z. B. 10.000,00',
	untilWhen: 'Bis wann',
	measuredBy: 'Woran wird das Ziel gemessen?',
	measuredByHint:
		'Wähl die Konten, auf denen du dafür sparst. Ohne Auswahl zählt dein gesamtes Nettovermögen.',

	// One asset or loan
	back: 'Vermögen',
	notFound: 'Nicht gefunden',
	debt: 'Restschuld',
	value: 'Wert',
	entryDeleted: 'Eintrag gelöscht',
	quantityNeededLater: 'Geht nicht: Ein späterer Verkauf braucht diese Menge.',
	updateDebt: 'Restschuld aktualisieren',
	updateValue: 'Wert aktualisieren',
	edit: 'Bearbeiten',
	purchaseOrSale: 'Nachkauf oder Verkauf',
	enterPrice: 'Preis eintragen',
	currentState: 'Aktueller Stand',
	loanNow: 'Kredit, aktuelle Restschuld',
	assetNow: 'Sachwert, aktueller Wert',
	ownValueToday: 'Heute zählt dein Wert von Hand. Ab morgen folgt der Wert wieder dem Preis.',
	followsPrice: (source: string, date: string) => `Folgt dem Preis von ${source} · Stand ${date}`,
	noPriceYet: 'Noch kein Preis – er wird abgerufen. Bis dahin zählt der letzte Wert.',
	priceFetchOff: 'Der Kursabruf ist aus. Trag den Preis über „Preis eintragen“ im Menü ein.',

	// Price link
	priceLink: 'Preisbindung',
	priceSource: 'Preisquelle',
	quantity: 'Menge',
	fineness: 'Feingehalt',
	premium: 'Aufschlag',
	discount: 'Abschlag',
	pricePer: (unit: string) => `Preis je ${unit}`,
	quantityHint: (name: string) =>
		`Eine neue Menge gilt erst ab ihrem Tag, frühere Werte bleiben gleich. Was du bezahlst oder bekommst, buchst du als Umbuchung zwischen deinem Konto und „${name}“.`,
	purchase: 'Nachkauf',
	purchaseWithoutQuantity: 'Nachkauf: Menge fehlt',
	saleWithoutQuantity: 'Verkauf: Menge fehlt',
	transferOn: (date: string) => `Umbuchung ${date}`,
	atStart: 'Am Anfang',
	enterPurchaseOrSale: 'Nachkauf oder Verkauf eintragen',

	// Values entered by hand
	ownValues: 'Bewertungen von Hand',
	history: 'Verlauf',
	startValue: 'Startwert',
	noneYet: 'Noch keine',
	followsDaily: 'Der Wert folgt jeden Tag dem Preis.',
	debtHint:
		'Trag ein, was laut Bank noch offen ist. Tilgungen, die du danach buchst, zieht die App selbst ab.',
	valueLinkedHint:
		'Dein Wert gilt nur für diesen Tag. An allen anderen Tagen folgt der Wert dem Preis.',
	valueHint: 'Trag ein, was der Gegenstand heute wert ist – zum Beispiel einmal im Jahr.',

	// Sheets
	changeEntry: 'Eintrag ändern',
	changeOnly:
		'Trag nur ein, was dazukommt oder weggeht, nicht die ganze Menge. Die Zahlung buchst du als Umbuchung.',
	quantityExample: 'z. B. 1',
	ownPriceHint: 'Ein Preis von Hand hat für seinen Tag Vorrang vor dem abgerufenen.',
	converted: (currency: string) => `Der Preis in ${currency} wird mit dem EZB-Kurs umgerechnet.`,
	priceIn: (currency: string, unit: string) => `Preis in ${currency} je ${unit}`,

	// Problems
	noMinus: 'Bitte den Betrag ohne Minuszeichen eingeben.',
	quantityNeeded: 'Bitte eine Menge größer als 0 eingeben, z. B. 1 oder 0,5.',
	otherUnit:
		'Zu diesem Sachwert gibt es Nachkäufe oder Verkäufe in einer anderen Einheit, die sich nicht umrechnen lässt.',
	quantityTooLarge: 'Diese Menge ist zu groß.',
	lessThanNothing: (date: string) => `Am ${date} wäre dann weniger als nichts da.`,
	notLinked: 'Dieser Sachwert folgt keinem Preis.',
	beforeStart: (date: string) =>
		`Bitte ein Datum ab dem ${date} wählen. Vorher gibt es diesen Sachwert nicht.`
};
