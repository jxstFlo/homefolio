export const de = {
	/**
	 * Categories the app creates on its first start. The German names are also what is stored in the
	 * database (src/lib/domain/categories.ts), so changing one here does not rename existing ones.
	 */
	defaults: {
		housing: 'Wohnen',
		rent: 'Miete',
		utilities: 'Nebenkosten',
		electricity: 'Strom',
		internetPhone: 'Internet & Telefon',
		food: 'Lebensmittel',
		groceries: 'Supermarkt',
		eatingOut: 'Restaurant & Lieferdienst',
		mobility: 'Mobilität',
		fuel: 'Tanken',
		publicTransport: 'Bus & Bahn',
		insurance: 'Versicherungen',
		leisure: 'Freizeit',
		subscriptions: 'Abos',
		health: 'Gesundheit',
		clothing: 'Kleidung',
		gifts: 'Geschenke',
		holidays: 'Urlaub',
		other: 'Sonstiges',
		salary: 'Gehalt',
		sideIncome: 'Nebeneinkünfte',
		interest: 'Zinsen',
		dividends: 'Dividenden',
		refunds: 'Erstattungen',
		correction: 'Korrektur'
	},

	// Pages
	ownParent: 'Eine Kategorie kann nicht sich selbst untergeordnet sein.',
	parentGone: 'Die Oberkategorie gibt es nicht mehr.',
	twoLevels: 'Es sind höchstens zwei Ebenen möglich.',
	sameKind: 'Ober- und Unterkategorie müssen beide Einnahme oder beide Ausgabe sein.',
	hasChildren:
		'Diese Kategorie hat selbst Unterkategorien und kann deshalb nicht untergeordnet werden.',
	notEditable: 'Diese Kategorie kann nicht bearbeitet werden.',
	kindInUse:
		'Zu dieser Kategorie gibt es schon Buchungen, Budgets, Vorlagen oder Daueraufträge. Die Art lässt sich deshalb nicht mehr ändern – leg dafür eine neue Kategorie an.',
	notArchivable: 'Diese Kategorie kann nicht archiviert werden.',
	otherTarget: 'Bitte eine andere Kategorie als Ziel wählen.',
	missing: 'Kategorie nicht gefunden.',
	systemNotMergeable: 'Systemkategorien können nicht zusammengeführt werden.',
	mergeSameKind: 'Es lassen sich nur Kategorien derselben Art zusammenführen.',
	mergeIntoChild: 'Eine Kategorie kann nicht in ihre eigene Unterkategorie überführt werden.',
	interestTarget: (name: string | number) =>
		`Die Buchungen in „${name}“ zählen in der Steuer als Zinsen. Deshalb geht das nur mit einer leeren Kategorie als Ziel.`,
	interestChildren: (name: string | number) =>
		`„${name}“ hat Unterkategorien, die in der Steuer als Zinsen zählen. Wähle deshalb eine Hauptkategorie als Ziel.`,
	add: 'Kategorie anlegen',
	notFound: 'Kategorie nicht gefunden',
	targetNeeded: 'Bitte die Zielkategorie wählen.',
	mergeMenu: 'Zusammenführen …',
	new: 'Neue Kategorie',
	archivedHint: 'Archiviert: steht nicht mehr zur Auswahl, alte Buchungen behalten sie.',
	belongsTo: 'Gehört zu',
	noParent: 'Keine (Hauptkategorie)',
	merge: 'Zusammenführen',
	mergeHint: (name: string | number) =>
		`Alle Buchungen von „${name}“ wandern in die gewählte Kategorie. „${name}“ wird danach gelöscht. Das lässt sich nicht rückgängig machen.`,
	target: 'Zielkategorie'
};
