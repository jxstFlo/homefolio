// After saving, the server redirects with a small hint in the address (e.g. "?ok=gespeichert").
// The app shows it as a toast and removes it from the address again.

import { t } from '../i18n/feedback/index.ts';

export interface Flash {
	text: string;
	/** Booking that was deleted and can be restored ("Rückgängig"). */
	restoreId?: string;
}

const OK: Record<string, () => string> = {
	gespeichert: () => t.bookingSaved,
	wiederhergestellt: () => t.bookingRestored,
	vorlage: () => t.bookedFromTemplate
};

const NOTES: Record<string, () => string> = {
	gleich: () => t.balanceMatches,
	gebucht: () => t.balanceAdjusted,
	kurs: () => t.priceSaved,
	abruf: () => t.pricesLoaded
};

/** Query parameters that only carry such a hint. */
export const FLASH_PARAMS = ['ok', 'geloescht', 'abgleich', 'hinweis'] as const;

export function readFlash(url: URL): Flash | null {
	const params = url.searchParams;
	const deleted = params.get('geloescht');
	if (deleted) return { text: t.bookingDeleted, restoreId: deleted };
	if (params.has('ok')) return { text: OK[params.get('ok') ?? '']?.() ?? t.saved };
	const note = params.get('abgleich') ?? params.get('hinweis');
	if (note) return { text: NOTES[note]?.() ?? t.saved };
	return null;
}

/** The same address without the hint parameters. */
export function withoutFlash(url: URL): URL {
	const clean = new URL(url);
	for (const name of FLASH_PARAMS) clean.searchParams.delete(name);
	return clean;
}
