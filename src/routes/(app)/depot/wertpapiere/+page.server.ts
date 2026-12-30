import { SECURITY_KIND_LABELS } from '#lib/domain/portfolio.ts';
import { getDb } from '#lib/server/db.ts';
import { latestEurPrice, listSecurities } from '#lib/server/services/portfolio.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	return {
		ok: url.searchParams.has('ok'),
		securities: listSecurities(db).map((security) => {
			const price = latestEurPrice(db, security);
			return {
				id: security.id,
				name: security.name,
				isin: security.isin,
				kindLabel: SECURITY_KIND_LABELS[security.kind],
				price: price?.price ?? null,
				priceDate: price?.date ?? null
			};
		})
	};
};
