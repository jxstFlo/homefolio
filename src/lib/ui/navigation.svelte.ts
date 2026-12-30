// App-like navigation: iOS page transitions (View Transitions API), "back" that returns to the
// previous screen, and the back target for the swipe from the left edge.

import { afterNavigate, beforeNavigate, goto, onNavigate, type Navigation } from '$app/navigation';
import { samePage } from '#lib/navigation.ts';
import { withoutFlash } from './flash.ts';

type Direction = 'forward' | 'back' | 'fade' | 'none';

/** Screens that are reached through the tab bar – switching between them does not slide. */
const TAB_ROOTS = ['/', '/buchungen', '/konten', '/mehr'];

let nextDirection: Direction | null = null;
/** Where the user came from with the last forward navigation. */
let previous: URL | null = null;
let previousIsBack = false;

/** Back target of the current screen (set by <Screen>), used by the edge swipe. */
export const backTarget = $state<{ href: string | null }>({ href: null });

/** The next navigation should animate in this direction (e.g. tab bar → fade). */
export function setNextTransition(direction: Direction): void {
	nextDirection = direction;
}

function depth(pathname: string): number {
	return pathname.split('/').filter(Boolean).length;
}

/** iOS already moved the page with its own back gesture: a second animation would be one too many. */
function animatedByBrowser(navigation: Navigation): boolean {
	const event = 'event' in navigation ? navigation.event : undefined;
	return event instanceof PopStateEvent && event.hasUAVisualTransition === true;
}

/** Waits until the app has shown the next page (or gives up after a moment). */
let arrived: (() => void) | null = null;
function arrival(): Promise<void> {
	return new Promise((resolve) => {
		const timer = setTimeout(resolve, 3000);
		arrived = () => {
			clearTimeout(timer);
			resolve();
		};
	});
}

function directionOf(navigation: Navigation): Direction {
	const from = navigation.from?.url;
	const to = navigation.to?.url;
	if (!from || !to) return 'none';
	if (navigation.type === 'popstate') return (navigation.delta ?? -1) < 0 ? 'back' : 'forward';
	if (from.pathname === to.pathname) return 'none';
	if (TAB_ROOTS.includes(from.pathname) && TAB_ROOTS.includes(to.pathname)) return 'fade';
	return depth(to.pathname) < depth(from.pathname) ? 'back' : 'forward';
}

/**
 * Goes back to `href`: through the history when that is where we came from (keeps scrolling).
 * Resolves when the page is there.
 */
export function goBack(href: string, direction: Direction = 'back'): Promise<void> {
	const done = arrival();
	setNextTransition(direction);
	if (previous && !previousIsBack && previous.pathname === href.split('?')[0]) {
		history.back();
	} else {
		void goto(href);
	}
	return done;
}

/** Call once in the app layout. */
export function setupNavigation(): void {
	// A link to the page that is already open: nothing to load, nothing to animate. In the main
	// navigation it scrolls to the top, like the tab bar of an iPhone app.
	beforeNavigate((navigation) => {
		if (navigation.type !== 'link' || !navigation.from || !navigation.to) return;
		if (!samePage(withoutFlash(navigation.from.url), navigation.to.url)) return;
		navigation.cancel();
		nextDirection = null;
		const link = navigation.event.target;
		if (!(link instanceof Element) || !link.closest('nav, [data-testid="sidebar"]')) return;
		const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
	});

	afterNavigate((navigation) => {
		if (navigation.type === 'enter' || navigation.shallow) return;
		previousIsBack = navigation.type === 'popstate' && (navigation.delta ?? -1) < 0;
		previous = navigation.from?.url ?? null;
		arrived?.();
		arrived = null;
	});

	onNavigate((navigation) => {
		if (navigation.shallow) return;
		const samePath = navigation.from?.url.pathname === navigation.to?.url.pathname;
		// only the content changes (month, filter): no page transition
		const direction = samePath ? 'none' : (nextDirection ?? directionOf(navigation));
		nextDirection = null;
		if (
			direction === 'none' ||
			navigation.willUnload ||
			animatedByBrowser(navigation) ||
			!document.startViewTransition ||
			window.matchMedia('(prefers-reduced-motion: reduce)').matches
		) {
			return;
		}
		document.documentElement.dataset.vt = direction;
		return new Promise((resolve) => {
			const transition = document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
			transition.finished.finally(() => delete document.documentElement.dataset.vt);
		});
	});
}
