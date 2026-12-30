import { language, type Language } from './language.ts';

/**
 * Puts the language files of one area together. The result reads like a plain object, but every
 * access gives the text in the language of the moment – so never copy a text into a constant of a
 * module (`const LABEL = t.save`): on the server it would keep the language of the first request.
 */
export function texts<T extends object>(files: Record<Language, T>): T {
	return new Proxy(files.de, {
		get: (_, key) => Reflect.get(files[language()], key)
	});
}

/** `plural(1, 'Tag', 'Tage')` → "1 Tag"; German and English have the same two forms. */
export function plural(count: number, one: string, other: string): string {
	return `${count} ${count === 1 ? one : other}`;
}
