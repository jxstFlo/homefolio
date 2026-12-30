// Which language the app speaks right now. Everything that turns something into text (dates, money,
// messages) asks here, so no function has to pass the language on.

export const LANGUAGES = ['de', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

/** Each in its own spelling, so that everybody finds the way back. */
export const LANGUAGE_NAMES: Record<Language, string> = { de: 'Deutsch', en: 'English' };

export const DEFAULT_LANGUAGE: Language = 'en';

export function isLanguage(value: unknown): value is Language {
	return LANGUAGES.includes(value as Language);
}

/**
 * In the browser the language never changes while a page is open: the page says which one it is.
 * Not taken from `lang`: a browser that translates pages rewrites that attribute, and the app would
 * suddenly read "1.234" differently.
 */
function languageOfPage(): Language {
	const page = typeof document === 'undefined' ? null : document.documentElement.dataset.language;
	return isLanguage(page) ? page : DEFAULT_LANGUAGE;
}

let source: () => Language = languageOfPage;

/** The server answers for several devices and jobs at once (src/lib/server/language.ts). */
export function setLanguageSource(newSource: () => Language): void {
	source = newSource;
}

export function language(): Language {
	return source();
}
