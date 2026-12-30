import { AsyncLocalStorage } from 'node:async_hooks';
import type { Cookies } from '@sveltejs/kit';
import {
	DEFAULT_LANGUAGE,
	isLanguage,
	setLanguageSource,
	type Language
} from '#lib/i18n/language.ts';
import { LANGUAGE_COOKIE } from '#lib/language-cookie.ts';

// The server works on several things at once, so the language belongs to the request or job.
const current = new AsyncLocalStorage<Language>();
setLanguageSource(() => current.getStore() ?? DEFAULT_LANGUAGE);

/** Runs `task` – also everything it waits for – in this language. */
export function inLanguage<T>(language: Language, task: () => T): T {
	return current.run(language, task);
}

/**
 * Normally the language from the settings. Input is read in the language of the page it was typed
 * on: "1.234" is 1234 on a German page and 1.234 on an English one, and another device may have
 * switched the language while the form was open. The page leaves its language in a cookie right
 * before it sends something (src/lib/ui/language.ts).
 *
 * No cookie: the page was open while the server got the update to two languages, so it is a German
 * one. Only requests to /api/ may come from elsewhere (shortcuts of the iPhone); they carry no typed
 * numbers in the notation of a page.
 */
export function requestLanguage(
	method: string,
	path: string,
	cookies: Pick<Cookies, 'get'>,
	setting: Language
): Language {
	if (method === 'GET' || method === 'HEAD') return setting;
	const ofPage = cookies.get(LANGUAGE_COOKIE);
	if (isLanguage(ofPage)) return ofPage;
	return path.startsWith('/api/') ? setting : 'de';
}
