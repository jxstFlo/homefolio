export const de = {
	ringOver: (name: string, amount: string, budget: string) =>
		`${name}: ${amount} über dem Budget von ${budget}`,
	ringLeft: (name: string, amount: string, budget: string) =>
		`${name}: noch ${amount} von ${budget}`,
	carried: (amount: string) => `inkl. ${amount} Übertrag`,
	spentOf: (spent: string, available: string) => `${spent} von ${available}`,
	usedUp: (name: string) => `${name} verbraucht`,
	exception: 'Ausnahme',
	over: 'zu viel',
	left: 'übrig',
	perDay: (amount: string) => `${amount} pro Tag`,
	exists: 'Für diese Kategorie gibt es schon ein Budget.',

	// Pages
	chooseMonth: 'Monat wählen',
	previousMonth: 'Vorheriger Monat',
	nextMonth: 'Nächster Monat',
	toCurrentMonth: 'Zum aktuellen Monat',
	empty: 'Noch keine Budgets',
	emptyHint:
		'Leg fest, wie viel du pro Monat für eine Kategorie ausgeben möchtest. Die App zeigt dir, wie viel noch übrig ist – und warnt ab 80 %.',
	total: 'Alle Budgets zusammen',
	overspent: 'zu viel ausgegeben',
	of: (amount: string) => `von ${amount}`,
	allUsed: 'Alle Budgets verbraucht',
	byCategory: 'Budgets je Kategorie',
	hint: 'Orange ab 80 %, rot ab 100 %. Tipp auf ein Budget, um es zu ändern.',
	notFound: 'Budget nicht gefunden',
	title: (name: string | number) => `Budget ${name}`,
	delete: 'Budget löschen',
	orders: 'Daueraufträge in diesem Budget',
	ordersOver: (month: string | number) =>
		`Im ${month} kosten sie allein schon mehr als dein Budget.`,
	inMonth: (month: string | number) => `Im ${month}`,
	newAmountFrom: (day: string) => `neuer Betrag ab ${day}`,
	insteadOf: 'statt',
	everyMonth: 'Jeden Monat',
	perMonth: 'Betrag pro Monat',
	rollover: 'Rest in den nächsten Monat mitnehmen',
	onlyIn: (month: string | number) => `Nur im ${month}`,
	exceptionHint:
		'Für einen einzelnen Monat kannst du einen anderen Betrag festlegen – zum Beispiel mehr im Urlaubsmonat. Feld leeren und speichern hebt die Ausnahme wieder auf.',
	thisMonth: 'Betrag in diesem Monat',
	saveException: 'Ausnahme speichern',
	deleteAsk: 'Budget löschen?',
	new: 'Neues Budget',
	allTaken: 'Für jede Ausgaben-Kategorie gibt es bereits ein Budget.',
	validFrom: (month: string | number) => `Gilt ab ${month} für jeden Monat.`
};
