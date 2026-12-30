import type { Db } from '#lib/db/client.ts';
import { formatCents, sumCents } from '#lib/money/index.ts';
import { getAccount } from './services/accounts.ts';
import { getCategory } from './services/categories.ts';
import type { WalletResult } from './services/wallet-payments.ts';
import { t } from '#lib/i18n/shortcuts/index.ts';

/** What the iPhone shows after sending its payments. */
export function walletAnswer(db: Db, { booked, waiting }: WalletResult): string {
	const parts: string[] = [];
	if (booked.length === 1) {
		const [entry] = booked;
		const category = entry.categoryId ? getCategory(db, entry.categoryId)?.name : undefined;
		const details = [entry.payee, category, getAccount(db, entry.accountId)?.name];
		parts.push(
			t.paymentBooked(formatCents(entry.amountCents), details.filter(Boolean).join(' · '))
		);
	} else if (booked.length > 1) {
		const total = formatCents(sumCents(booked.map((entry) => entry.amountCents)));
		parts.push(t.paymentsBooked(booked.length, total));
	}
	if (waiting > 0) {
		parts.push(waiting === 1 ? t.oneOpen : t.open(waiting));
	}
	return parts.join(' ') || t.nothingNew;
}
