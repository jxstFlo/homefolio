// Swipe from the left edge to go back, like in iOS apps: closes the open sheet or menu, otherwise
// leads to the previous screen.
//
// iOS has its own gesture for the browser history. Only one of the two may act:
// - Sheets and menus: the touch is claimed at once (preventDefault on touchstart), so iOS does not
//   leave the page behind an open menu. A tap at the edge still has to work: it is passed on.
// - Pages: in a Safari tab iOS does it alone. In the installed app ours runs too, because iOS only
//   follows the history (nothing happens after opening the app on a page). When iOS takes over, it
//   cancels our touch – then we stop as well.

/** Width of the strip at the left edge where the swipe starts. */
export const EDGE = 24;
/** Sheets: only as wide as their margin, so that no row loses taps and scrolling. */
const EDGE_OVERLAY = 18;
/** Finger must move this far before the direction is clear. */
const SLOP = 10;
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

export interface SwipeTarget {
	element: HTMLElement;
	/** A sheet or menu (true) or the page itself (false). */
	overlay: boolean;
	/** Closes the sheet or goes back; resolves when the next page is there. */
	finish: () => void | Promise<void>;
}

export function isIosBrowserTab(): boolean {
	const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
	const standalone =
		window.matchMedia('(display-mode: standalone)').matches ||
		(navigator as Navigator & { standalone?: boolean }).standalone === true;
	return ios && !standalone;
}

/** Far or fast enough to go back? `dx` in px, `ms` since the finger went down. */
export function completesSwipe(dx: number, ms: number, width: number): boolean {
	if (dx < 40) return false;
	return dx > width * 0.35 || dx / Math.max(1, ms) > 0.5;
}

/** Attaches the gesture; `target()` returns what a swipe would close right now (or null). */
export function edgeSwipe(target: () => SwipeTarget | null): () => void {
	let start: { x: number; y: number; time: number; target: SwipeTarget } | null = null;
	let active = false;
	/** The browser went back by itself (its own gesture). */
	let browserBackAt = -Infinity;

	const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	function place(element: HTMLElement, translate: string, transition = '') {
		element.style.transition = transition;
		element.style.translate = translate;
		if (!translate) element.style.boxShadow = '';
	}

	/** Back to where it was. */
	function settle(element: HTMLElement) {
		if (calm()) return place(element, '');
		place(element, '0px', `translate 300ms ${EASE}`);
		setTimeout(() => {
			if (!start) place(element, '');
		}, 320);
	}

	async function complete({ element, overlay, finish }: SwipeTarget) {
		if (!calm()) {
			place(element, '100%', 'translate 200ms ease-out');
			await new Promise((resolve) => setTimeout(resolve, 190));
		}
		if (overlay) {
			// it stays outside until it is removed (its own closing animation is not visible)
			void finish();
			setTimeout(() => element.isConnected && place(element, ''), 1000);
			return;
		}
		await finish();
		place(element, '');
		if (!calm()) {
			element.animate([{ opacity: 0, translate: '-6% 0' }, {}], { duration: 220, easing: EASE });
		}
	}

	const onStart = (event: TouchEvent) => {
		const touch = event.touches[0];
		start = null;
		active = false;
		if (event.touches.length > 1 || touch.clientX > EDGE) return;
		const current = target();
		if (!current || (current.overlay && touch.clientX > EDGE_OVERLAY)) return;
		if (current.overlay) {
			if (event.cancelable) event.preventDefault();
			// the sheet has its own gesture (pull down): it must not see this touch
			event.stopPropagation();
		}
		start = { x: touch.clientX, y: touch.clientY, time: performance.now(), target: current };
	};

	const onMove = (event: TouchEvent) => {
		if (!start) return;
		if (start.target.overlay) event.stopPropagation();
		const touch = event.touches[0];
		const dx = touch.clientX - start.x;
		const dy = touch.clientY - start.y;
		if (!active) {
			if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > SLOP) {
				// scrolling
				if (!start.target.overlay) start = null;
				return;
			}
			if (dx < SLOP) return;
			active = true;
		}
		if (event.cancelable) event.preventDefault();
		const { element } = start.target;
		place(element, `${Math.max(0, dx)}px`, 'none');
		element.style.boxShadow = '-8px 0 24px rgb(0 0 0 / 0.18)';
	};

	const onEnd = (event: TouchEvent) => {
		if (!start) return;
		const from = start;
		start = null;
		if (from.target.overlay) event.stopPropagation();
		const touch = event.changedTouches[0];
		const dx = (touch?.clientX ?? from.x) - from.x;
		const dy = (touch?.clientY ?? from.y) - from.y;
		if (!active) {
			// claimed at the start, but it was only a tap: do what the tap would have done
			if (from.target.overlay && Math.hypot(dx, dy) < SLOP) {
				const hit = document.elementFromPoint(from.x, from.y);
				hit?.closest<HTMLElement>('button, a, label, input')?.click();
			}
			return;
		}
		active = false;
		const browserWentBack = browserBackAt >= from.time;
		if (!browserWentBack && completesSwipe(dx, performance.now() - from.time, window.innerWidth))
			void complete(from.target);
		else settle(from.target.element);
	};

	/** iOS took the touch over (its own gesture, a call …): never go back twice. */
	const onCancel = (event: TouchEvent) => {
		if (!start) return;
		if (start.target.overlay) event.stopPropagation();
		const { element } = start.target;
		start = null;
		if (active) settle(element);
		active = false;
	};

	const onPop = () => (browserBackAt = performance.now());

	const listening = { capture: true, passive: false };
	window.addEventListener('touchstart', onStart, listening);
	window.addEventListener('touchmove', onMove, listening);
	window.addEventListener('touchend', onEnd, true);
	window.addEventListener('touchcancel', onCancel, true);
	window.addEventListener('popstate', onPop);
	return () => {
		window.removeEventListener('touchstart', onStart, true);
		window.removeEventListener('touchmove', onMove, true);
		window.removeEventListener('touchend', onEnd, true);
		window.removeEventListener('touchcancel', onCancel, true);
		window.removeEventListener('popstate', onPop);
	};
}
