export const de = {
	/** How gains and income of a security are taxed. */
	classes: {
		equity_fund: 'Aktienfonds',
		mixed_fund: 'Mischfonds',
		real_estate_fund: 'Immobilienfonds',
		foreign_real_estate_fund: 'Immobilienfonds Ausland',
		other_fund: 'Anderer Fonds',
		share: 'Aktie',
		standard: 'Anleihe, Zertifikat',
		private_sale: 'Krypto, Gold mit Auslieferung'
	},
	baseRate: (year: number) => `Basiszins ${year}`,
	percent: (rate: number) => `${rate} %`,
	pageMissing: 'Seite nicht gefunden',
	chooseYear: 'Jahr wählen',
	year: (year: number) => `Jahr ${year}`,
	taxEstimated: 'Steuer, geschätzt',

	depot: {
		none: 'Keine Vorabpauschale',
		covered: 'Durch deinen Freibetrag gedeckt',
		keepReady: 'Halte den Betrag auf dem Verrechnungskonto bereit',
		short: (account: string, amount: string) => `Auf „${account}“ fehlen dafür ${amount}`,
		enough: (account: string) => `Auf „${account}“ liegt genug Geld`
	},

	overview: {
		empty: 'Noch nichts zu versteuern',
		emptyText: 'Sobald du Zinsen buchst oder ein Depot anlegst, schätzt die App hier deine Steuer.',
		advanceDue: (year: number, date: string) =>
			`Steuer auf die Vorabpauschale ${year}, fällig am ${date}`,
		advancePerDepot: 'Vorabpauschale je Depot',
		advanceFooter:
			'So viel Geld sollte an dem Tag auf dem Verrechnungskonto liegen. Alles ist geschätzt, die Abrechnung deiner Bank zählt.',
		missingPrices: (count: number) =>
			count === 1 ? 'Bei einem Fonds fehlt ein Kurs' : `Bei ${count} Fonds fehlen Kurse`,
		missingPricesHint: 'Der Betrag oben ist deshalb zu niedrig.',
		allowances: 'Freistellungsaufträge',
		allowancesTooMuch: (sum: string, limit: string) =>
			`Zusammen ${sum}. Allein sind höchstens ${limit} erlaubt, das Doppelte nur für Ehepaare.`,
		allowancesSum: (sum: string, limit: string) =>
			`Zusammen ${sum} von höchstens ${limit}. Tippe auf eine Bank, um den Betrag einzutragen.`,
		/** After the amount: "200,00 € frei". */
		left: 'frei',
		allowanceOf: (bank: string) => `Freistellungsauftrag ${bank}`,
		used: (used: string, allowance: string) => `${used} von ${allowance} genutzt`,
		noAllowance: 'Kein Freistellungsauftrag eingetragen',
		assignBank: 'Ordne die Konten einer Bank zu, damit der Freibetrag zählt.',
		income: (year: number) => `Erträge ${year}`,
		dividends: 'Dividenden und Ausschüttungen',
		sales: 'Verkäufe',
		incomeFromCategory: (category: string) =>
			`Gezählt werden Buchungen in der Kategorie „${category}“ und die Transaktionen im Depot, jeweils vor Steuer. Ausländische Steuern auf Dividenden rechnet die App nicht an.`,
		incomeFromApp:
			'Gezählt werden die Zinsen, die die App bucht, und die Transaktionen im Depot, jeweils vor Steuer. Ausländische Steuern auf Dividenden rechnet die App nicht an.',
		afterTax: (amount: string) => `nach Steuer ${amount}`,
		advanceOf: (year: number) => `Vorabpauschale ${year}`,
		advanceHint: 'steuerpflichtiger Teil, kein Geldeingang',
		outside: 'Außerhalb der App',
		noIncome: 'Noch keine Erträge',
		losses: 'Verluste für später',
		lossesHint: 'senken die Steuer auf spätere Gewinne',
		privateSales: 'Krypto und Gold verkauft',
		privateSalesFooter:
			'Gewinne innerhalb eines Jahres gehören in deine Steuererklärung. Bleiben alle solchen Gewinne zusammen unter 1.000 € im Jahr, sind sie steuerfrei. Die Bank zieht hier nichts ab.',
		heldLonger: 'Länger als ein Jahr gehalten',
		taxFree: 'steuerfrei',
		soldWithinYear: 'Innerhalb eines Jahres verkauft',
		check: 'Bitte prüfen',
		checkFooter:
			'Die App hat die Steuerart nur geschätzt. Ändern kannst du sie beim Wertpapier unter „⋯“ und „Angaben bearbeiten“.',
		calculatedAs: (taxClass: string) => `gerechnet als ${taxClass}`,
		more: 'Mehr zu Steuern',
		noChurchTax: 'keine',
		calculatorHint: 'Was bleibt nach Steuer?'
	},

	basics: {
		none: 'Keine',
		hint: '8 % gelten in Bayern und Baden-Württemberg, 9 % in allen anderen Bundesländern.',
		baseRateHint:
			'Das Finanzministerium veröffentlicht ihn im Januar. Bis du ihn einträgst oder die App ihn mitbringt, rechnet sie mit dem Wert des Vorjahres.',
		notKnown: 'noch offen',
		baseRateError: 'Bitte einen Zinssatz eingeben, z. B. 3,2.'
	},

	allowance: {
		title: 'Freistellungsauftrag',
		hint: (year: number, limit: string) =>
			`Gilt ab ${year}, bis du für ein späteres Jahr etwas anderes einträgst. Allein kannst du höchstens ${limit} auf alle Banken verteilen.`,
		otherIncome: (year: number) => `Weitere Erträge ${year}`,
		otherIncomeHint: (year: number) =>
			`Nur nötig, wenn du ${year} bei dieser Bank Zinsen oder Dividenden bekommen hast, die nicht in der App stehen. Trag den steuerpflichtigen Betrag ein.`,
		tooMuch: (limit: string) => `Höchstens ${limit} (Ehepaare).`
	},

	advance: {
		title: 'Vorabpauschale',
		empty: 'Keine Fonds im Depot',
		emptyText: 'Eine Vorabpauschale gibt es nur für Fonds und ETFs, die du am 31. Dezember hast.',
		due: (date: string) => `Geschätzte Steuer, fällig ab ${date}`,
		collected: (date: string) => `Geschätzte Steuer, abgebucht ab ${date}`,
		running:
			'Das Jahr läuft noch. Es zählt, was du am 31. Dezember hast und wie der Kurs dann steht.',
		position: (name: string, amount: string) => `${name}, Vorabpauschale ${amount}`,
		unknown: 'unbekannt',
		partTaxFree: (taxClass: string, percent: number) => `${taxClass}, ${percent} % steuerfrei`,
		startMissing: (year: number) => `Kurs von Anfang ${year} fehlt. Trag ihn beim Wertpapier ein.`,
		endMissing: (year: number) => `Kurs von Ende ${year} fehlt. Trag ihn beim Wertpapier ein.`,
		prices: (quantity: string, start: string, end: string) =>
			`${quantity} Stück, Kurs von ${start} auf ${end}`,
		taxable: 'Davon steuerpflichtig',
		fromAllowance: (year: number) => `Aus dem Freibetrag ${year}`,
		allowanceIs: (amount: string) => `Freistellungsauftrag ${amount}`,
		noAllowance: 'kein Freistellungsauftrag eingetragen',
		howTitle: 'So wird gerechnet',
		how: 'Vorabpauschale = Kurs am Jahresanfang × Basiszins × 70 %, höchstens aber der Gewinn des Jahres. Ausschüttungen werden abgezogen, und Käufe zählen erst ab dem Kaufmonat. Sie ist eine Anzahlung: Was du hier versteuerst, zählt beim Verkauf nicht noch einmal. Alles ist geschätzt, die Abrechnung deiner Bank zählt.',
		ratePublished: 'vom Finanzministerium veröffentlicht',
		rateOwn: 'von dir eingetragen',
		rateEstimated: (year: number) =>
			`noch nicht veröffentlicht, gerechnet mit dem Wert von ${year}`,
		taxRate: 'Steuersatz',
		withSoli: 'mit Solidaritätszuschlag',
		withSoliAndChurch: (rate: number) => `mit Solidaritätszuschlag und ${rate} % Kirchensteuer`
	}
};
