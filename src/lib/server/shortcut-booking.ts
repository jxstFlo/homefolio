// "Ausgabe buchen" from an iOS Shortcut: the request carries words a person would say
// ("12,50", "Lebensmittel", "Bäcker"), this module turns them into a booking input.
import { z } from 'zod';
import type { Db } from '#lib/db/client.ts';
import { toIsoDate } from '#lib/dates.ts';
import { MAX_AMOUNT_CENTS, parseCents, type Cents } from '#lib/money/index.ts';
import { en } from '#lib/i18n/categories/en.ts';
import { storedName, type DefaultCategoryKey } from '#lib/domain/categories.ts';
import { listAccounts, type Account } from './services/accounts.ts';
import { listCategories, type Category } from './services/categories.ts';
import type { TransactionInput } from './services/transactions.ts';
import { getSetting } from './settings.ts';
import { t as formsTexts } from '#lib/i18n/forms/index.ts';
import { t } from '#lib/i18n/shortcuts/index.ts';

const text = (max: number) =>
	z.preprocess(
		(value) => (typeof value === 'number' ? String(value) : value),
		z.string().trim().max(max).optional()
	);

export const shortcutSchema = z.object({
	betrag: z.preprocess(
		(value) => (typeof value === 'number' ? String(value).replace('.', ',') : value),
		z
			.string({ error: () => t.amountMissing })
			.trim()
			.min(1, { error: () => t.amountMissing })
	),
	kategorie: text(80),
	empfaenger: text(120),
	konto: text(80),
	notiz: text(500),
	art: z.enum(['ausgabe', 'einnahme']).optional()
});

export type ShortcutInput = z.infer<typeof shortcutSchema>;

const norm = (value: string) => value.trim().toLocaleLowerCase('de');

const isExact = (name: string, wanted: string) => name === wanted;
const isStart = (name: string, wanted: string) => name.startsWith(wanted);

/** Standard categories are stored with their German name, own ones are called as they are stored. */
const stored = ({ name, defaultKey }: Category): string =>
	defaultKey ? storedName(defaultKey as DefaultCategoryKey) : name;
const shown = ({ name }: Category): string => name;
const english = ({ defaultKey }: Category): string =>
	defaultKey ? en.defaults[defaultKey as DefaultCategoryKey] : '';

/**
 * The stored name first: that is what a shortcut from before the second language contains, and it
 * must keep finding the same category. English names also count while the app speaks German, but
 * only when nothing else is called like that.
 */
const SEARCHES = [
	[stored, isExact],
	[shown, isExact],
	[stored, isStart],
	[shown, isStart],
	[english, isExact],
	[english, isStart]
] as const;

function findCategory(categories: Category[], name: string, kind: 'income' | 'expense') {
	const wanted = norm(name);
	const candidates = categories.filter((c) => c.kind === kind);
	const byId = candidates.find((c) => c.id === name);
	if (byId) return byId;
	for (const [called, matches] of SEARCHES) {
		const found = candidates.find((c) => matches(norm(called(c)), wanted));
		if (found) return found;
	}
	return undefined;
}

function findAccount(accounts: Account[], name: string) {
	const wanted = norm(name);
	return (
		accounts.find((a) => a.id === name) ??
		accounts.find((a) => norm(a.name) === wanted) ??
		accounts.find((a) => norm(a.name).startsWith(wanted))
	);
}

export type ShortcutResult = { ok: true; input: TransactionInput } | { ok: false; error: string };

/** Turns the shortcut's fields into a booking (amount always positive, like in the app). */
export function shortcutBooking(db: Db, raw: unknown, today: string = toIsoDate()): ShortcutResult {
	const parsed = shortcutSchema.safeParse(raw);
	if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
	const data = parsed.data;
	// from the iPhone, not from a page: always read the same way, whatever language the app speaks
	const amount = parseCents(data.betrag.replace(/€/g, '').replace(/^-/, ''), 'de');
	if (amount === null || amount <= 0) {
		return { ok: false, error: t.noAmount(data.betrag) };
	}
	if (amount > MAX_AMOUNT_CENTS) return { ok: false, error: formsTexts.amountTooLarge };
	const type = data.art === 'einnahme' ? 'income' : 'expense';

	const accounts = listAccounts(db);
	let account: Account | undefined;
	if (data.konto) {
		account = findAccount(accounts, data.konto);
		if (!account) return { ok: false, error: t.noSuchAccount(data.konto) };
	} else {
		const preferred = getSetting(db, 'default_account_id');
		account =
			accounts.find((a) => a.id === preferred) ??
			accounts.find((a) => a.type === 'checking') ??
			accounts[0];
	}
	if (!account) return { ok: false, error: t.accountFirst };

	let category: Category | undefined;
	if (data.kategorie) {
		category = findCategory(listCategories(db), data.kategorie, type);
		if (!category) return { ok: false, error: t.noSuchCategory(data.kategorie) };
	}

	const input: TransactionInput = {
		type,
		accountId: account.id,
		date: today,
		amountCents: amount as Cents,
		categoryId: category?.id ?? null,
		payee: data.empfaenger || null,
		note: data.notiz || null,
		source: 'quick'
	};
	return { ok: true, input };
}
