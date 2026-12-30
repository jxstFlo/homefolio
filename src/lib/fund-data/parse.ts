/**
 * Helpers for the holdings files of fund providers: CSV, numbers in German or English
 * notation, dates like "03.12.2026", "03.Dez.2026" or "Dec 03, 2026".
 */

/** Splits CSV text into rows (quotes, doubled quotes and line breaks inside quotes). */
export function parseCsv(text: string, separator?: string): string[][] {
	const source = text.replace(/^\uFEFF/, '');
	const sep = separator ?? guessSeparator(source);
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;
	for (let i = 0; i < source.length; i++) {
		const char = source[i];
		if (quoted) {
			if (char === '"' && source[i + 1] === '"') {
				field += '"';
				i++;
			} else if (char === '"') quoted = false;
			else field += char;
		} else if (char === '"') quoted = true;
		else if (char === sep) {
			row.push(field);
			field = '';
		} else if (char === '\n' || char === '\r') {
			if (char === '\r' && source[i + 1] === '\n') i++;
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else field += char;
	}
	if (field !== '' || row.length > 0) {
		row.push(field);
		rows.push(row);
	}
	return rows.map((cells) => cells.map((cell) => cell.trim()));
}

function guessSeparator(text: string): string {
	const sample = text.split(/\r?\n/).slice(0, 20).join('\n');
	const count = (char: string) => sample.split(char).length;
	return count(';') > count(',') ? ';' : ',';
}

/**
 * A positive or negative number from a provider file as an integer in millionths of its unit
 * ("4,8512" → 4_851_200; "1,234.5" → 1_234_500_000; "4.85E-2" → 48_500). Thousands separators
 * are recognised by position. Empty or "-" → null.
 */
export function parseNumberMicro(text: string): number | null {
	let value = text.trim().replace(/[%\s\u00a0']/g, '');
	if (value === '' || value === '-' || value === '–') return null;
	let exponent = 0;
	const exp = /^(.*?)[eE]([+-]?\d+)$/.exec(value);
	if (exp) {
		value = exp[1];
		exponent = Number(exp[2]);
	}
	const negative = value.startsWith('-') || (value.startsWith('(') && value.endsWith(')'));
	value = value.replace(/^[-(]|\)$/g, '');
	const lastDot = value.lastIndexOf('.');
	const lastComma = value.lastIndexOf(',');
	let decimal: '.' | ',' | null = null;
	if (lastDot >= 0 && lastComma >= 0) decimal = lastDot > lastComma ? '.' : ',';
	else if (lastComma >= 0) {
		// "1,234" (English thousands) vs "4,85" (German decimals)
		decimal = /^\d{1,3}(,\d{3})+$/.test(value) ? null : ',';
	} else if (lastDot >= 0) {
		decimal = /^\d{1,3}(\.\d{3}){2,}$/.test(value) ? null : '.';
	}
	const thousands = decimal === '.' ? ',' : decimal === ',' ? '.' : /[.,]/g;
	const [whole, fraction = ''] = (decimal ? value.split(decimal) : [value]).map((part, index) =>
		index === 0 ? part.replaceAll(thousands, '') : part
	);
	if (!/^\d*$/.test(whole) || !/^\d*$/.test(fraction) || whole + fraction === '') return null;
	const shift = 6 + exponent;
	const digits = whole + fraction;
	const point = whole.length + shift;
	let integer: bigint;
	if (point <= 0) integer = 0n;
	else if (point >= digits.length) integer = BigInt(digits + '0'.repeat(point - digits.length));
	else {
		integer = BigInt(digits.slice(0, point) || '0');
		if (digits[point] >= '5') integer += 1n;
	}
	const result = Number(negative ? -integer : integer);
	return Number.isSafeInteger(result) ? result : null;
}

const MONTHS: Record<string, number> = {
	jan: 1,
	feb: 2,
	mar: 3,
	mär: 3,
	maer: 3,
	apr: 4,
	may: 5,
	mai: 5,
	jun: 6,
	jul: 7,
	aug: 8,
	sep: 9,
	oct: 10,
	okt: 10,
	nov: 11,
	dec: 12,
	dez: 12
};

const iso = (y: number, m: number, d: number) =>
	y > 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31
		? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
		: null;

/** Finds the first date in a text: 2026-12-03, 03.12.2026, 03.Dez.2026, 3. Dezember 2026, Dec 03, 2026. */
export function findDate(text: string): string | null {
	let m = /(\d{4})-(\d{2})-(\d{2})/.exec(text);
	if (m) return iso(+m[1], +m[2], +m[3]);
	m = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(text);
	if (m) return iso(+m[3], +m[2], +m[1]);
	m = /(\d{1,2})\.?\s*([A-Za-zäÄ]{3,9})\.?\s*(\d{4})/.exec(text);
	if (m) {
		const month = MONTHS[m[2].slice(0, 3).toLowerCase()];
		if (month) return iso(+m[3], month, +m[1]);
	}
	m = /([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(text);
	if (m) {
		const month = MONTHS[m[1].slice(0, 3).toLowerCase()];
		if (month) return iso(+m[3], month, +m[2]);
	}
	return null;
}

/** Column positions by possible header names (case-insensitive, first match wins). */
export function findColumns<K extends string>(
	header: readonly string[],
	names: Record<K, readonly string[]>
): Record<K, number> {
	const folded = header.map((cell) => cell.toLowerCase().replace(/\s+/g, ' ').trim());
	const result = {} as Record<K, number>;
	for (const key of Object.keys(names) as K[]) {
		result[key] =
			names[key].map((name) => folded.indexOf(name.toLowerCase())).find((index) => index >= 0) ??
			-1;
	}
	return result;
}
