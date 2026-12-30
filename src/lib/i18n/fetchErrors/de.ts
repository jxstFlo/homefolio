export const de = {
	// Prices and exchange rates
	priceFailed: (symbol: string, status: number) =>
		`Kursabruf für ${symbol} fehlgeschlagen (HTTP ${status})`,
	noPrices: (symbol: string) => `Keine Kursdaten für ${symbol}`,
	searchFailed: (status: number) => `Suche fehlgeschlagen (HTTP ${status})`,
	ratesNoDate: 'EZB-Kurse: kein Datum gefunden',
	ratesEmpty: 'EZB-Kurse: keine Kurse gefunden',
	ratesUnreachable: (status: number) => `EZB-Kurse nicht erreichbar (HTTP ${status})`,
	needsTicker: (name: string) => `${name}: Ticker oder ISIN fehlt`,
	noTicker: (name: string) => `${name}: kein Ticker zur ISIN gefunden`,
	otherCurrency: (name: string, found: string, expected: string) =>
		`${name}: Kurse kommen in ${found}, das Wertpapier ist in ${expected} angelegt. Bitte die Währung anpassen.`,

	// Files of the fund providers
	fileTooLarge: (provider: string) => `${provider} hat eine viel zu große Datei geschickt`,
	tooSlow: (provider: string) => `${provider} hat nicht rechtzeitig geantwortet`,
	unreachable: (provider: string) => `${provider} ist gerade nicht erreichbar`,
	webPage: (provider: string) => `${provider} hat eine Webseite statt der Daten geschickt`,
	noFundNumber: 'iShares nennt keine Fondsnummer',
	listUnreadable: 'iShares hat eine unlesbare Fondsliste geschickt',
	notInList: (isin: string) => `iShares führt ${isin} nicht in seiner Fondsliste`,
	noTable: 'In der Datei wurde keine Tabelle mit Positionen gefunden',
	noDate: 'In der Datei steht kein Datum',
	noColumn: (column: string) => `In der Datei fehlt die Spalte „${column}“`,
	emptyTable: 'Die Tabelle enthält keine Positionen',
	emptyFile: 'Die Datei enthält keine Positionen',
	incomplete: 'Die Liste der Positionen ist unvollständig',
	excelTooLarge: 'Die Excel-Datei ist zu groß',
	excelInvalid: 'Keine gültige Excel-Datei (ZIP-Verzeichnis fehlt)',
	excelDamaged: 'Beschädigte Excel-Datei',
	excelNoSheet: 'Die Excel-Datei enthält kein Tabellenblatt',
	excelColumns: 'Die Excel-Datei hat zu viele Spalten',

	// Columns of these files
	columns: { country: 'Land', sector: 'Sektor', currency: 'Währung' }
};
