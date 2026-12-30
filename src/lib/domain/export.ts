import { formatDate } from '../dates.ts';
import { formatCents, type Cents } from '../money/index.ts';
import { ENTRY_TYPE_LABELS } from './transactions.ts';

export interface ExportRow {
	date: string;
	account: string;
	type: 'expense' | 'income' | 'transfer' | 'adjustment';
	amountCents: Cents;
	category: string | null;
	payee: string | null;
	note: string | null;
	tags: string[];
}

const HEADER = ['Datum', 'Konto', 'Art', 'Betrag', 'Kategorie', 'Empfänger', 'Notiz', 'Tags'];

function cell(value: string): string {
	// Leading =, +, -, @ would be run as a formula by spreadsheet programs.
	const safe = /^[=+\-@\t\r]/.test(value) && !/^-?\d/.test(value) ? `'${value}` : value;
	return /[";\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * All bookings as CSV the way German spreadsheet programs expect it: semicolons, amounts
 * with a decimal comma, dates as TT.MM.JJJJ, and a byte order mark so umlauts open correctly.
 */
export function transactionsCsv(rows: readonly ExportRow[]): string {
	const lines = rows.map((row) =>
		[
			formatDate(row.date),
			row.account,
			ENTRY_TYPE_LABELS[row.type],
			formatCents(row.amountCents, { symbol: false }).replaceAll('.', ''),
			row.category ?? '',
			row.payee ?? '',
			row.note ?? '',
			row.tags.join(', ')
		]
			.map(cell)
			.join(';')
	);
	return String.fromCharCode(0xfeff) + [HEADER.join(';'), ...lines].join('\r\n') + '\r\n';
}
