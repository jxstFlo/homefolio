// Privacy mode ("Privatmodus"): hides every amount in the app except in the bookings area,
// e.g. when someone can see the screen.
//
// - Usually ("Im Privatmodus öffnen", on by default) the app always opens hidden, and showing the
//   amounts takes Face ID or the password (src/lib/ui/reveal.svelte.ts). That they are shown is
//   only known to the open page: the next start is hidden again.
// - With that setting off, the choice is remembered per device in a cookie.
//
// Either way the server already renders the page hidden (no flash of numbers).

import { PRIVACY_COOKIE } from './privacy-cookie.ts';

/** Client-side state; on the server the value comes from the page data (never shared between requests). */
export const privacy = $state({ on: false });

export function setPrivacy(on: boolean): void {
	privacy.on = on;
	document.documentElement.dataset.privacy = on ? 'on' : 'off';
}

/** Keeps the current choice on this device (only used while the app does not open hidden). */
export function rememberPrivacy(): void {
	const oneYear = 60 * 60 * 24 * 365;
	document.cookie = `${PRIVACY_COOKIE}=${privacy.on ? '1' : '0'}; path=/; max-age=${oneYear}; samesite=lax`;
}
