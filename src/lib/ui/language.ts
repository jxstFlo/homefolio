// The language in the browser: a page keeps the one it was loaded with (src/lib/i18n/language.ts).
import { language, type Language } from '#lib/i18n/language.ts';
import { LANGUAGE_COOKIE } from '#lib/language-cookie.ts';
import { decimalSign } from '#lib/money/index.ts';

/** Tells the server how to read the numbers that are sent next. */
export function tellLanguage(): void {
	document.cookie = `${LANGUAGE_COOKIE}=${language()}; path=/; SameSite=Lax`;
}

/**
 * The server answers in another language (switched in the settings, maybe on another device): load
 * everything anew. Exchanging only the texts could leave numbers in an open form that then would be
 * read wrongly.
 */
export function followLanguage(answered: Language): void {
	if (answered !== language()) location.reload();
}

/**
 * The number keyboard of an iPhone offers the decimal sign of the region of the iPhone: a comma in
 * Germany, also while the app speaks English. There "1,234" shares would be read as 1234, so the
 * key types the sign of the app. Only with a touch keyboard – on a Mac both keys are there, and
 * "1,234.56" is the normal way to write it.
 */
function typeDecimalSign(event: InputEvent): void {
	const field = event.target;
	if (event.data !== ',' || decimalSign() === ',') return;
	if (!(field instanceof HTMLInputElement) || field.inputMode !== 'decimal') return;
	if (!matchMedia('(pointer: coarse)').matches) return;
	event.preventDefault();
	field.setRangeText(decimalSign(), field.selectionStart!, field.selectionEnd!, 'end');
	field.dispatchEvent(new InputEvent('input', { bubbles: true, data: decimalSign() }));
}

export function trackLanguage(root: Document): () => void {
	// from the start, for everything that is sent without a form …
	tellLanguage();
	// … and before any form sends its content: another tab may still speak the other language
	root.addEventListener('submit', tellLanguage, true);
	root.addEventListener('beforeinput', typeDecimalSign);
	return () => {
		root.removeEventListener('submit', tellLanguage, true);
		root.removeEventListener('beforeinput', typeDecimalSign);
	};
}
