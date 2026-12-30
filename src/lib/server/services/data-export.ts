import { desc, eq, inArray, isNull } from 'drizzle-orm';
import { APP_NAME } from '#lib/app-name.ts';
import type { Db } from '#lib/db/client.ts';
import {
	accounts,
	categories,
	tags,
	transactions,
	transactionSplits,
	transactionTags
} from '#lib/db/schema.ts';
import { categoryPath } from '#lib/domain/categories.ts';
import { inLanguage } from '#lib/server/language.ts';
import { transactionsCsv, type ExportRow } from '#lib/domain/export.ts';
import { t } from '#lib/i18n/backup/index.ts';

/**
 * All bookings as CSV rows; a split booking becomes one row per part. Always German, whatever
 * language the app speaks: spreadsheets and other programs rely on one format.
 */
export function exportTransactionsCsv(db: Db): string {
	return inLanguage('de', () => bookingsCsv(db));
}

function bookingsCsv(db: Db): string {
	const allCategories = db.select().from(categories).all();
	const path = (id: string | null) => {
		const category = id ? allCategories.find((c) => c.id === id) : undefined;
		return category ? categoryPath(category, allCategories) : null;
	};
	const rows = db
		.select({ transaction: transactions, accountName: accounts.name })
		.from(transactions)
		.innerJoin(accounts, eq(accounts.id, transactions.accountId))
		.where(isNull(transactions.deletedAt))
		.orderBy(desc(transactions.date), desc(transactions.createdAt))
		.all();
	const ids = rows.map((row) => row.transaction.id);
	const splits = ids.length
		? db.select().from(transactionSplits).where(inArray(transactionSplits.transactionId, ids)).all()
		: [];
	const tagRows = ids.length
		? db
				.select({ transactionId: transactionTags.transactionId, name: tags.name })
				.from(transactionTags)
				.innerJoin(tags, eq(tags.id, transactionTags.tagId))
				.all()
		: [];

	const result: ExportRow[] = [];
	for (const { transaction, accountName } of rows) {
		const base = {
			date: transaction.date,
			account: accountName,
			type: transaction.type,
			payee: transaction.payee,
			note: transaction.note,
			tags: tagRows.filter((tag) => tag.transactionId === transaction.id).map((tag) => tag.name)
		};
		const parts = splits.filter((split) => split.transactionId === transaction.id);
		if (parts.length === 0) {
			result.push({
				...base,
				amountCents: transaction.amountCents,
				category: path(transaction.categoryId)
			});
		} else {
			for (const part of parts)
				result.push({ ...base, amountCents: part.amountCents, category: path(part.categoryId) });
		}
	}
	return transactionsCsv(result);
}

/** Tables that are never exported: login data, device keys and access keys. */
const PRIVATE_TABLES = new Set([
	'users',
	'sessions',
	'__drizzle_migrations',
	'passkeys',
	'webauthn_challenges',
	'push_subscriptions',
	'api_tokens',
	'notification_log'
]);
/** Settings that are secrets of this server (key for push notifications). */
const PRIVATE_SETTINGS = new Set(['vapid_keys']);

/** Every table with all rows as JSON – a complete, readable copy of your data without the login. */
export function exportAllJson(db: Db, appVersion: string): string {
	const tables = db.$client
		.prepare(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
		)
		.all() as { name: string }[];
	const data: Record<string, unknown[]> = {};
	for (const { name } of tables) {
		if (PRIVATE_TABLES.has(name)) continue;
		const rows = db.$client.prepare(`SELECT * FROM "${name}"`).all() as Record<string, unknown>[];
		data[name] =
			name === 'settings' ? rows.filter((row) => !PRIVATE_SETTINGS.has(String(row.key))) : rows;
	}
	return JSON.stringify(
		{
			app: APP_NAME,
			version: appVersion,
			exportedAt: new Date().toISOString(),
			hint: t.jsonHint,
			tables: data
		},
		null,
		2
	);
}
