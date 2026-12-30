import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { NO_BANK_KEY } from '#lib/domain/accounts.ts';
import { isUuid } from '#lib/ids.ts';
import { getDb } from '#lib/server/db.ts';
import { reorderAccounts, reorderBanks } from '#lib/server/services/accounts.ts';
import type { RequestHandler } from './$types';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t } from '#lib/i18n/accounts/index.ts';

const id = z.string().refine(isUuid, { error: () => commonTexts.badId });
const ids = z.array(id).max(500);
const orderSchema = z.object({
	/** Banks top to bottom; "ohne-bank" stands for the group without bank. */
	banks: z
		.array(z.union([id, z.literal(NO_BANK_KEY)]))
		.max(500)
		.optional(),
	/** Accounts of one group (bank or "Ohne Bank") top to bottom. */
	accounts: ids.optional()
});

/** "Bearbeiten" in Konten: saves the order after each move (optimistic in the page). */
export const PUT: RequestHandler = async ({ request }) => {
	const parsed = orderSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) return json({ error: t.badOrder }, { status: 400 });
	const db = getDb();
	if (parsed.data.banks) reorderBanks(db, parsed.data.banks);
	if (parsed.data.accounts) reorderAccounts(db, parsed.data.accounts);
	return json({ ok: true });
};
