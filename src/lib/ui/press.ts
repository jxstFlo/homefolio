/** A quick tap is over before the eye sees it: the pressed look stays at least this long. */
const MIN_PRESSED_MS = 140;

/**
 * Makes controls with the class `press` feel alive (look: `@utility press` in src/app.css).
 * The light on a control follows the pointer or finger, and every tap is visible.
 * One listener for the whole page; returns the clean-up.
 */
export function trackPresses(root: Document): () => void {
	let pressed: HTMLElement | null = null;
	let since = 0;

	const control = (event: Event) =>
		event.target instanceof Element ? event.target.closest<HTMLElement>('.press') : null;

	const light = (element: HTMLElement, event: PointerEvent) => {
		const box = element.getBoundingClientRect();
		element.style.setProperty('--press-x', `${event.clientX - box.left}px`);
		element.style.setProperty('--press-y', `${event.clientY - box.top}px`);
	};

	const release = (element: HTMLElement | null, delay: number) => {
		if (!element) return;
		if (delay <= 0) element.removeAttribute('data-pressed');
		else setTimeout(() => element !== pressed && element.removeAttribute('data-pressed'), delay);
	};

	const move = (event: PointerEvent) => {
		const element = control(event);
		if (element) light(element, event);
	};
	const down = (event: PointerEvent) => {
		const element = control(event);
		if (!element || event.button > 0) return;
		light(element, event);
		element.setAttribute('data-pressed', '');
		pressed = element;
		since = event.timeStamp;
	};
	const up = (event: PointerEvent) => {
		const element = pressed;
		pressed = null;
		release(element, MIN_PRESSED_MS - (event.timeStamp - since));
	};
	// the finger started to scroll: no tap, so nothing stays pressed
	const cancel = () => {
		const element = pressed;
		pressed = null;
		release(element, 0);
	};

	root.addEventListener('pointermove', move, { passive: true });
	root.addEventListener('pointerdown', down, { passive: true });
	root.addEventListener('pointerup', up, { passive: true });
	root.addEventListener('pointercancel', cancel, { passive: true });
	return () => {
		root.removeEventListener('pointermove', move);
		root.removeEventListener('pointerdown', down);
		root.removeEventListener('pointerup', up);
		root.removeEventListener('pointercancel', cancel);
	};
}
