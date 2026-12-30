export const de = {
	// Notice at the top of the main screens, push message and settings
	notice: 'Datensicherung',
	later: 'Später',
	remindInAMonth: 'Erinnerung in einem Monat',
	diskFull: 'Der Speicher auf dem Server ist voll.',
	folderNotWritable: 'Die App kann nicht in den Sicherungsordner schreiben.',
	databaseDamaged: 'Die Datenbank ist beschädigt.',
	fileDamaged: (details: string) => `Die Sicherung ist beschädigt: ${details}`,
	unreachable: 'Sicherungen nicht erreichbar',
	folderNotReadable: 'Die App kann den Sicherungsordner nicht lesen.',
	latest: (time: string) => `Die letzte Sicherung ist vom ${time}.`,
	none: 'Es gibt noch keine Sicherung.',
	failed: 'Sicherung fehlgeschlagen',
	interrupted: 'Die Sicherung wurde unterbrochen.',
	outdated: 'Keine aktuelle Sicherung',
	missing: 'Keine Sicherung vorhanden',
	nightlyMissed: 'Die nächtliche Sicherung ist ausgeblieben.',
	copyDue: 'Zeit für eine Kopie',
	copyDueHint: 'Lade eine Sicherung herunter, falls der Server einmal kaputtgeht.',

	// Download and restore
	requestAgain: 'Bitte die Sicherung in den Einstellungen noch einmal anfordern.',
	wrongPassword: 'Das Passwort passt nicht zu dieser Sicherung, oder die Datei ist beschädigt.',
	notABackup: 'Die Datei ist keine Sicherung dieser App.',
	damaged: 'Die Sicherung ist beschädigt.',
	noUser: 'Die Sicherung enthält kein Passwort und kann nicht eingespielt werden.',
	wrongVersion:
		'Die Sicherung passt nicht zu dieser Version der App. Deine Daten sind unverändert.',
	jsonHint: 'Beträge in Cent, Stückzahlen in Trillionstel (10^-18), Kurse in Zehntausendstel.'
};
