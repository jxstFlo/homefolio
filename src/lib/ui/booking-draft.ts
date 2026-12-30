// A booking that is being typed when the app lock closes the screen. Unlocking loads the app anew,
// so the form would be empty: the draft waits in this tab's session storage and is used up by the
// form that opens at the same address afterwards.

/** After this time a started booking is no longer brought back. */
const MAX_AGE_MS = 30 * 60_000;

const key = () => `draft:${location.pathname}${location.search}`;

export function keepDraft(values: object): void {
	try {
		sessionStorage.setItem(key(), JSON.stringify({ at: Date.now(), values }));
	} catch {
		// storage full or switched off: nothing to keep then
	}
}

/** The draft for this address, once. */
export function takeDraft<T>(): T | null {
	try {
		const text = sessionStorage.getItem(key());
		sessionStorage.removeItem(key());
		const draft = text ? (JSON.parse(text) as { at: number; values: T }) : null;
		return draft && Date.now() - draft.at < MAX_AGE_MS ? draft.values : null;
	} catch {
		return null;
	}
}
