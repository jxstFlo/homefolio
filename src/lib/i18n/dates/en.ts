import type { de } from './de.ts';

const months = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];

const short = (month: string) => months[Number(month) - 1].slice(0, 3);

/**
 * The month is always a word: 03/04/2026 would be April in London and March in New York.
 */
export const en: typeof de = {
	months,
	weekdays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
	date: (year, month, day) => `${Number(day)} ${short(month)} ${year}`,
	dayMonth: (month, day) => `${Number(day)} ${short(month)}`,
	weekdayDate: (weekday, year, month, day) =>
		`${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekday]} ${Number(day)} ${short(month)} ${year}`.trim(),
	today: 'Today',
	yesterday: 'Yesterday',
	implausible: (first, last) => `Please check the year. It can be from ${first} to ${last}.`
};
