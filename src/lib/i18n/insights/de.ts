export const de = {
	excludedBefore: 'Ohne Krypto und Sachwerte (',
	excludedAfter: {
		region: ') – sie haben keine Region. Sie stehen unter „Klasse“.',
		country: ') – sie haben kein Land. Sie stehen unter „Klasse“.',
		sector: ') – sie haben keinen Sektor. Sie stehen unter „Klasse“.',
		currency: ') – sie haben keine Währung. Sie stehen unter „Klasse“.',
		asset_class: ') – sie haben keine Klasse. Sie stehen unter „Klasse“.'
	},
	refreshHint:
		'Lädt die Zusammensetzung deiner ETFs bei iShares und Xtrackers (nur die Kennung des ETFs wird übertragen). Automatisch einmal im Monat.',
	lastRefresh: (day: string) => `Zuletzt: ${day}.`,
	unassigned: 'Nicht zugeordnet',
	splitBy: (title: string | number) => `Verteilung ${title}`,
	regions: 'Regionen',
	countries: 'Länder',
	sectors: 'Sektoren',
	currencies: 'Währungen',
	assetClasses: 'Anlageklassen',
	region: 'Region',
	country: 'Land',
	sector: 'Sektor',
	class: 'Klasse',
	fromProvider: 'vom Fondsanbieter',
	fromIndex: 'Grunddaten des Index',
	fromCountries: 'aus den Ländern abgeleitet',
	fromKind: 'aus der Art des Wertpapiers',
	notUnderstood: (part: string | number) =>
		`„${part}“ verstehe ich nicht. Schreib z. B. „USA 60, Europa 40“.`,
	twice: (name: string | number) => `„${name}“ kommt doppelt vor.`,
	notHundred: 'Die Anteile müssen zusammen 100 % ergeben.',

	// Page
	providerOff: 'Die Daten der Fondsanbieter sind in den Einstellungen abgeschaltet.',
	more: (count: string | number) => `Weitere (${count})`,
	notLoaded: (reason: string | number) => `Anbieterdaten nicht geladen: ${reason}`,
	noDataHint: 'Keine Daten – wähle den Index oder trag die Aufteilung ein.',
	old: (day: string) => `Daten älter als drei Monate (Stand ${day}).`,
	withoutData: (dimensions: string | number) => `Ohne Daten: ${dimensions}.`,
	empty: 'Noch keine Insights',
	emptyAccount: (name: string | number) =>
		`Sobald in „${name}“ Wertpapiere oder Krypto liegen, siehst du hier, wie sie sich auf Regionen, Länder und Branchen verteilen.`,
	emptyHint:
		'Sobald du Wertpapiere, Krypto oder Sachwerte erfasst hast, siehst du hier, wie sich dein Vermögen auf Regionen, Länder und Branchen verteilt.',
	introAccount: (name: string | number) =>
		`Nur „${name}“: deine ETFs aufgeteilt auf das, was in ihnen steckt, zusammen mit Aktien und Krypto.`,
	intro:
		'Deine ETFs aufgeteilt auf das, was in ihnen steckt – zusammen mit Aktien, Krypto und Sachwerten.',
	splitChoice: 'Aufteilung nach',
	largest: 'Größte Einzelpositionen',
	largestHint:
		'Über alle ETFs (mit Anbieterdaten) und deine Aktien. Anteil an allen Wertpapieren und Krypto.',
	ofDepot: 'deines Depots',
	sources: 'Datenquellen deiner ETFs',
	sourcesHint: (day: string) =>
		`Eigene Angaben haben Vorrang, dann Anbieterdaten, dann die mitgelieferten Index-Daten (Stand ${day}).`,
	asOfSuffix: (day: string) => ` · Stand ${day}`,
	noData: 'Keine Daten',
	updated: 'Aktualisiert',
	providerOffHint: 'Anbieterdaten sind aus. Einschalten unter Einstellungen → Insights.',
	updateNow: 'Jetzt aktualisieren',
	toSettings: 'Zu den Einstellungen'
};
