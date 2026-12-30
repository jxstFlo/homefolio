import { sql } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { cents, type Cents } from '#lib/money/index.ts';

export interface MonthlyCategoryTotal {
	month: string;
	type: 'expense' | 'income';
	/** Null for bookings without a category. */
	categoryId: string | null;
	/** Signed sum: expenses negative, income positive. */
	totalCents: Cents;
}

/**
 * Income and expenses per month and category between two dates (inclusive). Split bookings
 * count with each part in its own category. Transfers and corrections are left out –
 * they are neither income nor expense.
 */
export function monthlyCategoryTotals(db: Db, from: string, to: string): MonthlyCategoryTotal[] {
	const rows = db.all<{
		month: string;
		type: 'expense' | 'income';
		categoryId: string | null;
		total: number;
	}>(sql`
		select substr(t.date, 1, 7) as month,
		       t.type as type,
		       coalesce(s.category_id, t.category_id) as categoryId,
		       sum(coalesce(s.amount_cents, t.amount_cents)) as total
		from transactions t
		left join transaction_splits s on s.transaction_id = t.id
		where t.deleted_at is null
		  and t.type in ('expense', 'income')
		  and t.date >= ${from} and t.date <= ${to}
		group by 1, 2, 3
		order by 1`);
	return rows.map((row) => ({
		month: row.month,
		type: row.type,
		categoryId: row.categoryId,
		totalCents: cents(row.total)
	}));
}
