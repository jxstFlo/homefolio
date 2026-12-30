const months = [
	'Januar',
	'Februar',
	'März',
	'April',
	'Mai',
	'Juni',
	'Juli',
	'August',
	'September',
	'Oktober',
	'November',
	'Dezember'
];

/** Day and month arrive with two digits ("02"), as they stand in an ISO date. */
export const de = {
	months,
	/** Sunday first, like `Date.getUTCDay()`. */
	weekdays: ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'],
	/** 14.11.2026 */
	date: (year: string, month: string, day: string) => `${day}.${month}.${year}`,
	/** 14.11. */
	dayMonth: (month: string, day: string) => `${day}.${month}.`,
	/** Mi. 2.12.2026 – the weekday counts from Sunday = 0, the year may be empty */
	weekdayDate: (weekday: number, year: string, month: string, day: string) =>
		`${['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'][weekday]} ${Number(day)}.${Number(month)}.${year}`,
	today: 'Heute',
	yesterday: 'Gestern',
	implausible: (first: number, last: number) =>
		`Bitte prüf das Jahr – möglich ist ${first} bis ${last}.`
};
