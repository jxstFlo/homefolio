// Pull to refresh, built for Safari on the iPhone:
// - only the small indicator moves, and only with transform/opacity (no layout work while the
//   finger moves; updates are batched per animation frame),
// - it starts only at the very top of the page and only for a gesture that goes down first, so
//   normal scrolling and the back swipe from the left edge are never taken over,
// - only the page data is reloaded (not the whole page), and the indicator always disappears:
//   after loading, after an error and at the latest after REFRESH_TIMEOUT_MS.

/** Indicator travel (px) needed to refresh. */
export const PULL_THRESHOLD = 72;
/** Indicator travel never goes beyond this. */
export const PULL_MAX = 120;
/** The spinner disappears after this, even if the data has not arrived. */
export const REFRESH_TIMEOUT_MS = 8_000;
/** Finger movement before a gesture counts as a pull (or as something else). */
const SLOP = 8;
/** Hidden position above the bar. */
const HIDDEN_Y = -56;

/** Finger distance → indicator travel, with rubber-band resistance like iOS. */
export function pullDistance(fingerDy: number): number {
	if (fingerDy <= 0) return 0;
	return PULL_MAX * (1 - Math.exp(-fingerDy / 160));
}

/** 0 … 1: how far the pull is towards refreshing. */
export function pullProgress(distance: number): number {
	return Math.max(0, Math.min(1, distance / PULL_THRESHOLD));
}

export type RefreshOutcome = 'done' | 'failed' | 'timeout';

/** Runs `load`, but waits at most `timeoutMs`. Never throws. */
export async function settleWithin(
	load: () => Promise<unknown>,
	timeoutMs: number = REFRESH_TIMEOUT_MS
): Promise<RefreshOutcome> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<RefreshOutcome>((resolve) => {
		timer = setTimeout(() => resolve('timeout'), timeoutMs);
	});
	const loading = (async (): Promise<RefreshOutcome> => {
		try {
			await load();
			return 'done';
		} catch {
			return 'failed';
		}
	})();
	try {
		return await Promise.race([loading, timeout]);
	} finally {
		clearTimeout(timer);
	}
}

interface Options {
	/** Fixed element that moves down with the finger. */
	indicator: HTMLElement;
	/** Turning part inside the indicator. */
	spinner: HTMLElement;
	onrefresh: () => Promise<unknown>;
	/** Called with true while loading (for a screen-reader status). */
	onbusy?: (busy: boolean) => void;
}

type State = 'idle' | 'maybe' | 'pulling' | 'refreshing' | 'hiding';

/** Starts pull to refresh on the window. Returns a clean-up function. */
export function pullToRefresh({ indicator, spinner, onrefresh, onbusy }: Options): () => void {
	let state: State = 'idle';
	let startX = 0;
	let startY = 0;
	let distance = 0;
	let frame = 0;
	let hideTimer: ReturnType<typeof setTimeout> | undefined;

	const setState = (next: State) => {
		state = next;
		indicator.dataset.state = next;
	};

	const draw = (travel: number, animated: boolean) => {
		const progress = pullProgress(travel);
		indicator.style.transition = animated
			? 'transform 260ms cubic-bezier(0.32, 0.72, 0, 1), opacity 200ms ease'
			: 'none';
		indicator.style.transform = `translate3d(0, ${HIDDEN_Y + travel}px, 0) scale(${0.5 + 0.5 * progress})`;
		indicator.style.opacity = String(travel <= 0 ? 0 : Math.min(1, progress * 1.4));
		if (state !== 'refreshing') spinner.style.transform = `rotate(${progress * 300}deg)`;
	};

	const schedule = () => {
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			if (state === 'pulling') draw(distance, false);
		});
	};

	const hide = () => {
		setState('hiding');
		spinner.classList.remove('animate-spin');
		draw(0, true);
		distance = 0;
		clearTimeout(hideTimer);
		hideTimer = setTimeout(() => {
			if (state === 'hiding') setState('idle');
		}, 280);
	};

	const atTop = () => window.scrollY <= 0;
	const sheetOpen = () => document.querySelector('[role="dialog"][aria-modal="true"]') !== null;

	const onStart = (event: TouchEvent) => {
		if (state === 'refreshing' || event.touches.length !== 1) return;
		if (!atTop() || sheetOpen()) return;
		startX = event.touches[0].clientX;
		startY = event.touches[0].clientY;
		setState('maybe');
	};

	const onMove = (event: TouchEvent) => {
		if (state !== 'maybe' && state !== 'pulling') return;
		if (event.touches.length !== 1) return cancel();
		const dx = event.touches[0].clientX - startX;
		const dy = event.touches[0].clientY - startY;
		if (state === 'maybe') {
			if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
			// up or sideways first: that is scrolling or the back swipe, not a pull
			if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || !atTop()) {
				setState('idle');
				return;
			}
			setState('pulling');
		}
		if (!atTop()) return cancel();
		distance = pullDistance(dy - SLOP);
		schedule();
	};

	const cancel = () => {
		if (state === 'maybe') setState('idle');
		else if (state === 'pulling') hide();
	};

	const onEnd = async () => {
		if (state === 'maybe') return setState('idle');
		if (state !== 'pulling') return;
		if (distance < PULL_THRESHOLD) return hide();
		setState('refreshing');
		onbusy?.(true);
		spinner.style.transform = '';
		spinner.classList.add('animate-spin');
		draw(PULL_THRESHOLD, true);
		await settleWithin(onrefresh);
		onbusy?.(false);
		if ((state as State) === 'refreshing') hide();
	};

	const onVisibility = () => {
		if (document.visibilityState === 'hidden') cancel();
	};

	setState('idle');
	draw(0, false);
	window.addEventListener('touchstart', onStart, { passive: true });
	window.addEventListener('touchmove', onMove, { passive: true });
	window.addEventListener('touchend', onEnd, { passive: true });
	window.addEventListener('touchcancel', cancel, { passive: true });
	document.addEventListener('visibilitychange', onVisibility);
	return () => {
		cancelAnimationFrame(frame);
		clearTimeout(hideTimer);
		window.removeEventListener('touchstart', onStart);
		window.removeEventListener('touchmove', onMove);
		window.removeEventListener('touchend', onEnd);
		window.removeEventListener('touchcancel', cancel);
		document.removeEventListener('visibilitychange', onVisibility);
	};
}
