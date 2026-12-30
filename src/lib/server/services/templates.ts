import { asc, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { templates } from '#lib/db/schema.ts';
import { uuidv7 } from '#lib/ids.ts';
import type { Cents } from '#lib/money/index.ts';
import { getSetting } from '../settings.ts';
import { listAccounts } from './accounts.ts';
import { createTransaction } from './transactions.ts';

export type Template = typeof templates.$inferSelect;

export interface TemplateInput {
	name: string;
	type: 'expense' | 'income';
	accountId: string | null;
	categoryId: string | null;
	amountCents: Cents | null;
	payee: string | null;
}

export function listTemplates(db: Db): Template[] {
	return db.select().from(templates).orderBy(asc(templates.sortOrder), asc(templates.name)).all();
}

/**
 * Order for the booking form: the template used most recently first, then the most used one,
 * then the order from the template list. Unused templates come last.
 */
export function listTemplatesByUse(db: Db): Template[] {
	return db
		.select()
		.from(templates)
		.orderBy(
			sql`${templates.lastUsedAt} is null`,
			desc(templates.lastUsedAt),
			desc(templates.useCount),
			asc(templates.sortOrder),
			asc(templates.name)
		)
		.all();
}

/** A booking was saved after the template filled the form. Unknown ids are ignored. */
export function recordTemplateUse(db: Db, id: string, now: Date = new Date()): void {
	db.update(templates)
		.set({ useCount: sql`${templates.useCount} + 1`, lastUsedAt: now.toISOString() })
		.where(eq(templates.id, id))
		.run();
}

export function getTemplate(db: Db, id: string): Template | undefined {
	return db.select().from(templates).where(eq(templates.id, id)).get();
}

export function createTemplate(db: Db, input: TemplateInput): string {
	const id = uuidv7();
	const max = db
		.select({ max: sql<number>`coalesce(max(${templates.sortOrder}), 0)` })
		.from(templates)
		.get();
	db.insert(templates)
		.values({ id, ...input, sortOrder: (max?.max ?? 0) + 1 })
		.run();
	return id;
}

export function updateTemplate(db: Db, id: string, input: TemplateInput): void {
	db.update(templates).set(input).where(eq(templates.id, id)).run();
}

export function deleteTemplate(db: Db, id: string): void {
	db.delete(templates).where(eq(templates.id, id)).run();
}

/** Account a template books on: its own, else the default account, else the first one. */
export function templateAccountId(db: Db, template: Template): string | null {
	const accounts = listAccounts(db);
	const preferred = template.accountId ?? getSetting(db, 'default_account_id');
	return (accounts.find((account) => account.id === preferred) ?? accounts[0])?.id ?? null;
}

/**
 * "Mit einem Tipp erfassen": books a template that has an amount, dated `date`.
 * Returns the id of the new booking, or null when the template needs more input.
 */
export function bookTemplate(db: Db, id: string, date: string): string | null {
	const template = getTemplate(db, id);
	const accountId = template ? templateAccountId(db, template) : null;
	if (!template || template.amountCents === null || !accountId) return null;
	return createTransaction(db, {
		type: template.type,
		accountId,
		date,
		amountCents: template.amountCents,
		categoryId: template.categoryId,
		payee: template.payee ?? template.name,
		source: 'template'
	}).id;
}
