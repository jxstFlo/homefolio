// The second tap of a double tap. After the first one a menu is already gone, so the second one
// would hit whatever lies behind it – in the worst case "Speichern".

const DOUBLE_TAP_MS = 300;
/** Two taps of one finger land about here; a tap further away is meant for something else. */
const NEAR_PX = 32;

/** Call it with the tap that closes a menu: a second tap at the same place does nothing. */
export function ignoreSecondTap(first: MouseEvent): void {
	if (first.detail === 0) return; // from the keyboard: there is no place it could hit
	const until = performance.now() + DOUBLE_TAP_MS;
	const stop = () => window.removeEventListener('click', onClick, true);
	const onClick = (event: MouseEvent) => {
		if (event === first) return;
		const near = Math.hypot(event.clientX - first.clientX, event.clientY - first.clientY) < NEAR_PX;
		if (event.detail === 0 || !near || performance.now() > until) return;
		event.preventDefault();
		event.stopImmediatePropagation();
	};
	window.addEventListener('click', onClick, true);
	setTimeout(stop, DOUBLE_TAP_MS);
}
