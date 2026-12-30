// Kept free of zod: the lock screen uses it in the browser, too.

// Browsers silently drop tabs and line breaks inside an address.
// eslint-disable-next-line no-control-regex
const NOT_IN_A_PATH = /[\\\u0000-\u001f\u007f]/;

/** Only allow redirects to pages of this app (no external or protocol-relative URLs). */
export function safeRedirectTarget(value: string | null | undefined): string {
	if (!value || !value.startsWith('/') || NOT_IN_A_PATH.test(value)) return '/';
	// "//example.org" and "/.//example.org" would leave the app
	try {
		const target = new URL(value, 'http://app.invalid');
		const inside = target.origin === 'http://app.invalid' && !target.pathname.startsWith('//');
		return inside ? value : '/';
	} catch {
		return '/';
	}
}
