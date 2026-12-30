/** Building blocks that every page uses (src/lib/components/ui/) and the error page. */
export const de = {
	cancel: 'Abbrechen',
	close: 'Schließen',
	closeInput: 'Eingabe schließen',
	closeMessage: 'Meldung schließen',
	moreActions: 'Weitere Aktionen',
	backTo: (page: string) => `Zurück: ${page}`,
	showAmounts: 'Beträge wieder anzeigen',
	hideAmounts: 'Beträge ausblenden',
	refreshing: 'Wird aktualisiert …',
	loading: 'Lädt …',
	optional: 'optional',
	choose: 'Bitte wählen',
	search: 'Suchen',
	nothingFound: 'Nichts gefunden.',
	/** Keys of the calculator, read out by VoiceOver. */
	keys: {
		plus: 'Plus',
		minus: 'Minus',
		times: 'Mal',
		dividedBy: 'Geteilt durch',
		equals: 'Ausrechnen',
		decimal: 'Komma',
		back: 'Rücktaste',
		clear: 'Leeren',
		ok: 'OK'
	},
	error: {
		title: 'Fehler',
		notFound: 'Diese Seite gibt es nicht.',
		notFoundHint: 'Vielleicht wurde sie verschoben oder der Link ist nicht mehr aktuell.',
		failed: 'Da ist etwas schiefgelaufen.',
		failedHint: 'Bitte versuch es noch einmal. Alles, was schon gespeichert war, ist noch da.',
		toOverview: 'Zur Übersicht'
	}
};
