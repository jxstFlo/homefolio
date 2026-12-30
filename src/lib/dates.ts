import { t } from './i18n/dates/index.ts';

export const APP_TIME_ZONE = 'Europe/Berlin';

const isoDateFormat = new Intl.DateTimeFormat('en-CA', {
	timeZone: APP_TIME_ZONE,
	year: 'numeric',
	month: '2-digit',
	day: '2-digit'
});

const timeFormat = new Intl.DateTimeFormat('de-DE', {
	timeZone: APP_TIME_ZONE,
	hour: '2-digit',
	minute: '2-digit'
});

/** Calendar date in Germany as `YYYY-MM-DD` for a point in time. */
export function toIsoDate(date: Date = new Date()): string {
	return isoDateFormat.format(date);
}

/** Year, month and day as written in the ISO date (two digits). */
function digits(isoDate: string): [string, string, string] {
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
	if (!match) throw new RangeError(`Invalid ISO date: ${isoDate}`);
	return [match[1], match[2], match[3]];
}

/** `2026-11-14` → `14.11.2026`, in English `14 Nov 2026` */
export function formatDate(isoDate: string): string {
	return t.date(...digits(isoDate));
}

/** `2026-11-14` → `14.11.`, in English `14 Nov` (chart labels, first day of a range) */
export function formatDayMonth(isoDate: string): string {
	const [, month, day] = digits(isoDate);
	return t.dayMonth(month, day);
}

const weekdayOf = (isoDate: string) => new Date(`${isoDate.slice(0, 10)}T00:00:00Z`).getUTCDay();

/**
 * `2026-12-02` → `Mi. 2.12.2026` (short, for forms). `shortYear` for the narrow line of a new
 * booking: this year `Mi. 2.12.`, other years `Mi. 2.12.25`. In English `Wed 2 Dec 2026`.
 */
export function formatDateWeekday(
	isoDate: string,
	options: { shortYear?: boolean; today?: string } = {}
): string {
	const [year, month, day] = digits(isoDate);
	let yearText = year;
	if (options.shortYear)
		yearText = (options.today ?? toIsoDate()).startsWith(year) ? '' : year.slice(2);
	return t.weekdayDate(weekdayOf(isoDate), yearText, month, day);
}

/** ISO timestamp (UTC) → `14.11.2026, 03:00` in German time. */
export function formatDateTime(isoTimestamp: string): string {
	const date = new Date(isoTimestamp);
	return `${formatDate(toIsoDate(date))}, ${timeFormat.format(date)}`;
}

// ---------------------------------------------------------------------------
// Calendar arithmetic on ISO dates (`YYYY-MM-DD`) and months (`YYYY-MM`).
// Pure string/UTC math, so results never depend on the server's time zone.
// ---------------------------------------------------------------------------

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^\d{4}-\d{2}$/;

export function isIsoDate(value: unknown): value is string {
	if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
	const [y, m, d] = value.split('-').map(Number);
	const date = new Date(Date.UTC(y, m - 1, d));
	return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Years that make sense in a household. A typo like 0202 would create a history of 1,800 years. */
export const FIRST_YEAR = 1970;
export const LAST_YEAR = 2100;

/** A real date in a year that can be meant – for everything the user types in. */
export function isPlausibleDate(value: unknown): value is string {
	if (!isIsoDate(value)) return false;
	const year = Number(value.slice(0, 4));
	return year >= FIRST_YEAR && year <= LAST_YEAR;
}

export const implausibleDate = (): string => t.implausible(FIRST_YEAR, LAST_YEAR);

export function isIsoMonth(value: unknown): value is string {
	if (typeof value !== 'string' || !ISO_MONTH.test(value)) return false;
	const month = Number(value.slice(5));
	return month >= 1 && month <= 12;
}

function parts(isoDate: string): [number, number, number] {
	const [y, m, d] = isoDate.split('-').map(Number);
	return [y, m, d];
}

function iso(y: number, m: number, d: number): string {
	return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function daysInMonth(year: number, month: number): number {
	return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function addDays(isoDate: string, days: number): string {
	const [y, m, d] = parts(isoDate);
	const date = new Date(Date.UTC(y, m - 1, d + days));
	return iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Number of days from `from` to `to` (negative if `to` is earlier). */
export function diffDays(from: string, to: string): number {
	const [y1, m1, d1] = parts(from);
	const [y2, m2, d2] = parts(to);
	return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/**
 * Adds months and puts the result on `dayOfMonth`. Days that do not exist in the target
 * month fall on its last day (31 → 30 April, 28/29 February).
 */
export function addMonths(isoDate: string, months: number, dayOfMonth?: number): string {
	const [y, m, d] = parts(isoDate);
	const index = y * 12 + (m - 1) + months;
	const year = Math.floor(index / 12);
	const month = (index % 12) + 1;
	return iso(year, month, Math.min(dayOfMonth ?? d, daysInMonth(year, month)));
}

/** `2026-11-14` → `2026-11` */
export function monthOf(isoDate: string): string {
	return isoDate.slice(0, 7);
}

export function firstDayOfMonth(month: string): string {
	return `${month}-01`;
}

export function lastDayOfMonth(month: string): string {
	const [y, m] = month.split('-').map(Number);
	return iso(y, m, daysInMonth(y, m));
}

export function addMonthsToMonth(month: string, months: number): string {
	return monthOf(addMonths(firstDayOfMonth(month), months));
}

/** All months from `from` to `to` (both inclusive). */
export function monthRange(from: string, to: string): string[] {
	const result: string[] = [];
	for (let month = from; month <= to; month = addMonthsToMonth(month, 1)) result.push(month);
	return result;
}

/** `2026-11` → `November 2026` */
export function formatMonth(month: string): string {
	return `${t.months[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

/** `2026-11` → `Nov 26` (for chart axes) */
export function formatMonthShort(month: string): string {
	return `${t.months[Number(month.slice(5, 7)) - 1].slice(0, 3)} ${month.slice(2, 4)}`;
}

/** `2026-11-14` → `Samstag, 14.11.2026`; today and yesterday are named. */
export function formatDayHeading(isoDate: string, today: string = toIsoDate()): string {
	if (isoDate === today) return t.today;
	if (isoDate === addDays(today, -1)) return t.yesterday;
	return `${t.weekdays[weekdayOf(isoDate)]}, ${formatDate(isoDate)}`;
}
