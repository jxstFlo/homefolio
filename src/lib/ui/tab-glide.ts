// The highlight of the tab bar is one piece of glass that glides from tab to tab, like in iOS:
// it follows the finger across the bar, and the tab below it opens when the finger lifts.
// The arithmetic lives here, the look in src/app.css ("Tab bar"), the wiring in TabBar.svelte.

/** Finger moved this far (px): it glides, it is no longer a plain tap. */
export const GLIDE_SLOP = 8;
/** Finger this far (px) above or below the bar: lifting it opens nothing, as a way out. */
export const GLIDE_ESCAPE = 72;

export interface Spring {
	/** Position, in tabs from the left (0 = first tab, 1.5 = between the second and the third). */
	x: number;
	/** Speed, in tabs per second. */
	v: number;
}

/** Follows the finger closely. */
export const FOLLOW = { stiffness: 900, damping: 54 };
/** Comes to rest on a tab, with a hint of a bounce. */
export const SETTLE = { stiffness: 320, damping: 29 };

/** Where the middle of the highlight belongs when the finger is at `clientX`. */
export function tabPosition(clientX: number, left: number, width: number, count: number): number {
	const position = ((clientX - left) / width) * count - 0.5;
	return Math.min(count - 1, Math.max(0, position));
}

/** Has the finger left the bar (upwards or downwards)? */
export function escaped(clientY: number, top: number, bottom: number): boolean {
	return clientY < top - GLIDE_ESCAPE || clientY > bottom + GLIDE_ESCAPE;
}

/** One step of a damped spring towards `target`; long pauses (page change) do not make it jump. */
export function springStep(
	{ x, v }: Spring,
	target: number,
	seconds: number,
	{ stiffness, damping }: { stiffness: number; damping: number }
): Spring {
	const steps = 4;
	const dt = Math.min(seconds, 1 / 30) / steps;
	for (let i = 0; i < steps; i++) {
		v += (stiffness * (target - x) - damping * v) * dt;
		x += v * dt;
	}
	return { x, v };
}

export function atRest({ x, v }: Spring, target: number): boolean {
	return Math.abs(target - x) < 0.002 && Math.abs(v) < 0.02;
}

/** Glass in motion gets longer (share of a tab). */
export function stretch(v: number): number {
	return Math.min(0.28, Math.abs(v) * 0.03);
}
