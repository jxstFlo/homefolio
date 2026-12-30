/**
 * Writes a minimal .xlsx file (ZIP with one worksheet) for the tests – the counterpart of
 * src/lib/fund-data/xlsx.ts. Strings go to sharedStrings.xml, numbers stay numbers.
 */
import { crc32, deflateRawSync } from 'node:zlib';

const escape = (text: string) =>
	text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const column = (index: number): string =>
	index < 26
		? String.fromCharCode(65 + index)
		: column(Math.floor(index / 26) - 1) + column(index % 26);

/** A ZIP archive with any content, by file name. */
export function writeZip(files: [string, string | Uint8Array][]): Uint8Array {
	const encoder = new TextEncoder();
	const local: Buffer[] = [];
	const central: Buffer[] = [];
	let offset = 0;
	for (const [name, content] of files) {
		const nameBytes = Buffer.from(encoder.encode(name));
		const raw = Buffer.from(typeof content === 'string' ? encoder.encode(content) : content);
		const data = deflateRawSync(raw);
		const crc = crc32(raw);
		const header = Buffer.alloc(30);
		header.writeUInt32LE(0x04034b50, 0);
		header.writeUInt16LE(20, 4);
		header.writeUInt16LE(8, 8);
		header.writeUInt32LE(crc, 14);
		header.writeUInt32LE(data.length, 18);
		header.writeUInt32LE(raw.length, 22);
		header.writeUInt16LE(nameBytes.length, 26);
		local.push(header, nameBytes, data);
		const entry = Buffer.alloc(46);
		entry.writeUInt32LE(0x02014b50, 0);
		entry.writeUInt16LE(20, 4);
		entry.writeUInt16LE(20, 6);
		entry.writeUInt16LE(8, 10);
		entry.writeUInt32LE(crc, 16);
		entry.writeUInt32LE(data.length, 20);
		entry.writeUInt32LE(raw.length, 24);
		entry.writeUInt16LE(nameBytes.length, 28);
		entry.writeUInt32LE(offset, 42);
		central.push(entry, nameBytes);
		offset += header.length + nameBytes.length + data.length;
	}
	const centralSize = central.reduce((sum, b) => sum + b.length, 0);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(files.length, 8);
	end.writeUInt16LE(files.length, 10);
	end.writeUInt32LE(centralSize, 12);
	end.writeUInt32LE(offset, 16);
	return new Uint8Array(Buffer.concat([...local, ...central, end]));
}

export function writeXlsx(rows: (string | number | null)[][], p = ''): Uint8Array {
	const strings: string[] = [];
	const sheetRows = rows
		.map((row, r) => {
			const cells = row
				.map((value, c) => {
					if (value === null) return '';
					const ref = `${column(c)}${r + 1}`;
					if (typeof value === 'number') return `<${p}c r="${ref}"><${p}v>${value}</${p}v></${p}c>`;
					strings.push(value);
					return `<${p}c r="${ref}" t="s"><${p}v>${strings.length - 1}</${p}v></${p}c>`;
				})
				.join('');
			return `<${p}row r="${r + 1}">${cells}</${p}row>`;
		})
		.join('');
	return writeZip([
		[
			'[Content_Types].xml',
			'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'
		],
		[
			'xl/sharedStrings.xml',
			`<?xml version="1.0" encoding="UTF-8"?><${p}sst>${strings.map((s) => `<${p}si><${p}t>${escape(s)}</${p}t></${p}si>`).join('')}</${p}sst>`
		],
		[
			'xl/worksheets/sheet1.xml',
			`<?xml version="1.0" encoding="UTF-8"?><${p}worksheet><${p}sheetData>${sheetRows}</${p}sheetData></${p}worksheet>`
		]
	]);
}

/**
 * The same workbook as the DWS website writes it: every element of the spreadsheet carries the
 * namespace prefix "x:" (`<x:row>` instead of `<row>`).
 */
export function writePrefixedXlsx(rows: (string | number | null)[][]): Uint8Array {
	return writeXlsx(rows, 'x:');
}

/** An invented list in the exact layout of the DWS file of December 2026 (no date in it). */
export function xtrackersLiveFixture(
	body: (string | number | null)[][] = [
		[
			'ALPHA SOFTWARE INC',
			'US00ALPHA004',
			'Vereinigte Staaten von Amerika',
			'USD',
			'Aktien',
			'Informationstechnologie',
			0.6
		],
		[
			'GAMMA RAIL PLC',
			'GB000GAMMA06',
			'Großbritannien (UK)',
			'GBP',
			'Aktien',
			'Industrieunternehmen',
			0.2
		],
		['HAN CHIPS LTD', 'KR000HANCH01', 'Süd Korea', 'KRW', 'Depository Receipts', 'Material', 0.15],
		['Beispiel Fonds', 'LU00000FUND1', '-', 'USD', 'Share Class', 'unbekannt', 0.03],
		['EURO CURRENCY', '_CURRENCYEUR', '-', 'EUR', 'Cash', 'unbekannt', 0.02],
		['INDEX FUTURE MAR27', '___FUTURE1', 'Deutschland', 'USD', 'Future', 'unbekannt', 'N/A']
	]
): Uint8Array {
	return writePrefixedXlsx([
		['Obwohl die Informationen in diesem Dokument aus Quellen stammen (Haftungshinweis).'],
		[
			'',
			'Name',
			'ISIN',
			'Country',
			'Currency',
			'Exchange',
			'Type of Security',
			'Rating',
			'Primary Listing',
			'Industry Classification',
			'Weighting'
		],
		...body.map(([name, isin, country, currency, type, sector, weight], index) => [
			index + 1,
			name,
			isin,
			country,
			currency,
			'-',
			type,
			'-',
			'-',
			sector,
			weight
		])
	]);
}

/** An invented Xtrackers-style constituents list (test data only). */
export function xtrackersFixture(): Uint8Array {
	return writeXlsx([
		['Xtrackers Beispiel Europe UCITS ETF (erfunden, nur Testdaten)'],
		['Stand', '28.11.2026'],
		[],
		['Name', 'ISIN', 'Country', 'Currency', 'Industry Classification', 'Weighting'],
		['ZETA WERKE AG', 'DE000ZETA001', 'Germany', 'EUR', 'Industrials', 0.5],
		['ETA FOODS SA', 'FR00000ETA02', 'France', 'EUR', 'Consumer Staples', 0.3],
		['THETA TECH NV', 'NL0000THETA3', 'Netherlands', 'EUR', 'Information Technology', '1E-1'],
		['ALPHA SOFTWARE INC', 'US00ALPHA004', 'United States', 'USD', 'Information Technology', 0.1],
		[],
		['Nur zum Testen.']
	]);
}
