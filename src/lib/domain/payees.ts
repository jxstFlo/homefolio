/**
 * Payee suggestions for the booking form. The server sends one precomputed entry per payee
 * (how often it was booked, when last, with which category and amount); the form ranks them on
 * every keystroke in the browser – no request per key.
 */
export interface PayeeStat {
	payee: string;
	/** Number of bookings with this payee. */
	count: number;
	/** Date of the last booking (ISO), for ties. */
	lastDate: string;
	/** Creation time of the last booking, for ties on the same day. */
	lastCreatedAt: string;
	type: 'expense' | 'income';
	categoryId: string | null;
	/** Amount of the last booking in cents, always positive. */
	lastAmountCents: number;
}

export const PAYEE_SUGGESTION_LIMIT = 5;

const normalize = (text: string) => text.toLocaleLowerCase('de').normalize('NFC');
/** Characters that separate words in a payee name ("Bäckerei Schmidt", "Rewe-Markt", "H&M"). */
const SEPARATOR = /[\s\-–/&.,'’()]/;

/** 0 = matches at the start of a word, 1 = somewhere inside, null = no match. */
export function matchTier(payee: string, query: string): 0 | 1 | null {
	const name = normalize(payee);
	const q = normalize(query.trim());
	if (!q) return null;
	let index = name.indexOf(q);
	if (index === -1) return null;
	while (index !== -1) {
		if (index === 0 || isWordStart(name, index)) return 0;
		index = name.indexOf(q, index + 1);
	}
	return 1;
}

function isWordStart(name: string, index: number): boolean {
	return SEPARATOR.test(name[index - 1]);
}

/**
 * Word-start matches first, then matches anywhere. Within a group: most bookings first,
 * then the most recently used. Case does not matter. At most `limit` entries.
 */
export function rankPayees(
	stats: readonly PayeeStat[],
	query: string,
	limit = PAYEE_SUGGESTION_LIMIT
): PayeeStat[] {
	const ranked: { stat: PayeeStat; tier: 0 | 1 }[] = [];
	for (const stat of stats) {
		const tier = matchTier(stat.payee, query);
		if (tier !== null) ranked.push({ stat, tier });
	}
	ranked.sort(
		(a, b) =>
			a.tier - b.tier ||
			b.stat.count - a.stat.count ||
			compareDesc(a.stat.lastDate, b.stat.lastDate) ||
			compareDesc(a.stat.lastCreatedAt, b.stat.lastCreatedAt) ||
			a.stat.payee.localeCompare(b.stat.payee, 'de')
	);
	return ranked.slice(0, limit).map((entry) => entry.stat);
}

const compareDesc = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);
