import { plural } from '../texts.ts';

export const de = {
	/** Note of an interest booking when the rate changed within the month. */
	rateUntil: (rate: string, day: string) => `${rate} bis ${day}`,
	then: ', dann ',
	afterwards: 'danach',
	segment: (days: number, rate: string) => `${plural(days, 'Tag', 'Tage')} mit ${rate}`,
	promo: 'Aktionszins',
	promoRate: (rate: string) => `${rate} Aktionszins`,

	// Rates and credits
	dayTaken: 'Ab diesem Tag gibt es schon einen Zinssatz. Tippe ihn an, um ihn zu ändern.',
	endBeforeStart: 'Das Ende liegt vor dem Beginn.',
	overlaps: (from: string, until: string) =>
		`Überschneidet sich mit dem Aktionszins vom ${from} bis ${until}.`,

	// Messages
	noInterest: 'Dieses Konto bekommt keine Zinsen.',
	rateGone: 'Den Zinssatz gibt es nicht mehr.',
	normalRateNeeded: 'Bitte den normalen Zinssatz danach eingeben, z. B. 1,25.',
	alreadyPaid: 'Für diese Zeit sind schon Zinsen gebucht. Was soll damit passieren?',
	alreadyPaidSeveral: 'Für diese Zeit sind schon mehrere Zinsen gebucht. Was soll damit passieren?',

	// Pages
	rateDeleted: 'Zinssatz gelöscht',
	new: 'Neuer Zinssatz',
	empty: 'Noch kein Zinssatz',
	emptyHint: 'Trag ein, was deine Bank zahlt. Die App schreibt die Zinsen dann von selbst gut.',
	enter: 'Zinssatz eintragen',
	nextCreditExpected: (day: string) => `Nächste Gutschrift am ${day}, voraussichtlich`,
	parts: 'So setzt sich die Gutschrift zusammen',
	partsHint:
		'Gerechnet mit dem Kontostand von heute, für jeden Tag einzeln. Kommt Geld dazu oder geht etwas ab, ändert sich der Betrag.',
	rates: 'Zinssätze',
	ratesHint:
		'Tippe auf einen Zinssatz, um ihn zu ändern. Schon gebuchte Zinsen ändern sich nur, wenn du zustimmst.',
	rateNotFound: 'Zinssatz nicht gefunden',
	promoEndNeeded: 'Bitte das Ende des Aktionszinses wählen.',
	validFromHint:
		'Ab diesem Tag zählt der neue Zinssatz, der Tag davor noch mit dem alten. Mit 0 zahlt die Bank ab dann keine Zinsen mehr.',
	promoHintRate: (rate: string) =>
		`Danach gelten wieder ${rate}. Die App erinnert dich, bevor der Aktionszins endet.`,
	promoHint: 'Danach gilt der normale Zins. Die App erinnert dich, bevor der Aktionszins endet.',
	change: 'Zinssatz ändern',
	delete: 'Zinssatz löschen',
	kind: 'Art des Zinssatzes',
	normal: 'Normaler Zins',
	perYear: 'Zinssatz pro Jahr',
	validUntil: 'Gilt bis',
	lastDay: 'letzter Tag',
	rateAfter: 'Zinssatz danach',
	alreadyBooked: 'Schon gebuchte Zinsen',
	keepHint:
		'Die Buchungen bleiben, wie sie sind. Der neue Zinssatz zählt für alles, was noch nicht gutgeschrieben ist.',
	updateHint: 'Die App ändert genau diese Buchungen auf den neuen Betrag.',
	booked: 'gebucht',
	newAmount: 'neu',
	whatToDo: 'Was soll mit den Buchungen passieren?',
	keep: 'So lassen',
	update: 'Anpassen',
	deleteAsk: 'Zinssatz löschen?',
	deleteHint: 'Schon gebuchte Zinsen bleiben, wie sie sind.'
};
