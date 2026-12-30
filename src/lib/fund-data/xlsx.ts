/**
 * Reads the first worksheet of an .xlsx file into rows of text – just enough for the holdings
 * lists of fund providers, without an extra library. An .xlsx is a ZIP archive of XML files.
 * Element names may carry a namespace prefix (DWS writes `<x:row>` instead of `<row>`).
 */
import { inflateRawSync } from 'node:zlib';
import { t } from '#lib/i18n/fetchErrors/index.ts';

/** All unpacked parts together; the largest real lists have a few MB. */
const MAX_UNPACKED = 64 * 1024 * 1024;
/** Real lists have about 15 columns. */
const MAX_COLUMNS = 1000;

/** Unpacks one part, but not beyond `limit` bytes (a tiny file can hold gigabytes of zeros). */
function inflate(raw: Uint8Array, limit: number): Uint8Array {
	try {
		return new Uint8Array(inflateRawSync(raw, { maxOutputLength: Math.max(limit, 1) }));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE')
			throw new Error(t.excelTooLarge, { cause: error });
		throw error;
	}
}

function unzip(data: Uint8Array): Map<string, Uint8Array> {
	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	// "End of central directory" record: last 22 bytes (+ comment)
	let end = -1;
	for (let i = data.length - 22; i >= Math.max(0, data.length - 65_557); i--) {
		if (view.getUint32(i, true) === 0x06054b50) {
			end = i;
			break;
		}
	}
	if (end < 0) throw new Error(t.excelInvalid);
	const count = view.getUint16(end + 10, true);
	let offset = view.getUint32(end + 16, true);
	const files = new Map<string, Uint8Array>();
	const decoder = new TextDecoder();
	let unpacked = 0;
	for (let n = 0; n < count; n++) {
		if (view.getUint32(offset, true) !== 0x02014b50) throw new Error(t.excelDamaged);
		const method = view.getUint16(offset + 10, true);
		const compressedSize = view.getUint32(offset + 20, true);
		const nameLength = view.getUint16(offset + 28, true);
		const extraLength = view.getUint16(offset + 30, true);
		const commentLength = view.getUint16(offset + 32, true);
		const localOffset = view.getUint32(offset + 42, true);
		const name = decoder.decode(data.subarray(offset + 46, offset + 46 + nameLength));
		const localNameLength = view.getUint16(localOffset + 26, true);
		const localExtraLength = view.getUint16(localOffset + 28, true);
		const start = localOffset + 30 + localNameLength + localExtraLength;
		const raw = data.subarray(start, start + compressedSize);
		if (method === 0) files.set(name, raw);
		else if (method === 8) {
			const content = inflate(raw, MAX_UNPACKED - unpacked);
			unpacked += content.length;
			files.set(name, content);
		}
		offset += 46 + nameLength + extraLength + commentLength;
	}
	return files;
}

const decodeXml = (text: string) =>
	text
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
		.replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
		.replace(/&amp;/g, '&');

/** Text of all <t> elements inside a piece of XML (rich text has several runs). */
const textOf = (xml: string) =>
	[...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)]
		.map((m) => decodeXml(m[1]))
		.join('');

/** "C12" → 2 (zero-based column). */
function columnIndex(ref: string): number {
	const letters = /^[A-Z]+/.exec(ref)?.[0] ?? 'A';
	return [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

/** Rows of the first worksheet; numbers stay as they are stored (e.g. "4.8512E-2"). */
export function readXlsx(data: Uint8Array): string[][] {
	const files = unzip(data);
	const text = (name: string) => {
		const file = files.get(name);
		return file ? new TextDecoder().decode(file) : null;
	};
	const shared = [
		...(text('xl/sharedStrings.xml') ?? '').matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)
	].map((m) => textOf(m[1]));
	const sheetName =
		[...files.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort()[0] ??
		null;
	const sheet = sheetName ? text(sheetName) : null;
	if (!sheet) throw new Error(t.excelNoSheet);
	const rows: string[][] = [];
	for (const row of sheet.matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
		const cells: string[] = [];
		for (const cell of row[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
			const attributes = cell[1];
			const body = cell[2] ?? '';
			const ref = /\br="([A-Z]+\d+)"/.exec(attributes)?.[1];
			const type = /\bt="(\w+)"/.exec(attributes)?.[1];
			const value = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body)?.[1];
			let content = '';
			if (type === 's' && value !== undefined) content = shared[Number(value)] ?? '';
			else if (type === 'inlineStr') content = textOf(body);
			else if (value !== undefined) content = decodeXml(value);
			const index = ref ? columnIndex(ref) : cells.length;
			if (index >= MAX_COLUMNS) throw new Error(t.excelColumns);
			while (cells.length < index) cells.push('');
			cells[index] = content.trim();
		}
		rows.push(cells);
	}
	return rows;
}
