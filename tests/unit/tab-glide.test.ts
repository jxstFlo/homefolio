import { describe, expect, it } from 'vitest';
import {
	atRest,
	escaped,
	FOLLOW,
	SETTLE,
	springStep,
	stretch,
	tabPosition,
	type Spring
} from '../../src/lib/ui/tab-glide.ts';

/** 60 pictures per second until the highlight rests; returns how long it took and how far it went. */
function run(from: number, target: number, spring: typeof SETTLE) {
	let state: Spring = { x: from, v: 0 };
	let furthest = from;
	for (let frame = 1; frame <= 300; frame++) {
		state = springStep(state, target, 1 / 60, spring);
		furthest = Math.max(furthest, state.x);
		if (atRest(state, target)) return { ms: (frame * 1000) / 60, furthest };
	}
	throw new Error('never rests');
}

describe('gliding highlight of the tab bar', () => {
	it('puts the highlight below the finger', () => {
		// bar from 20 to 380 px, four tabs of 90 px each: middles at 65, 155, 245, 335
		expect(tabPosition(65, 20, 360, 4)).toBe(0);
		expect(tabPosition(245, 20, 360, 4)).toBe(2);
		expect(tabPosition(200, 20, 360, 4)).toBe(1.5);
	});

	it('never leaves the bar at the sides', () => {
		expect(tabPosition(0, 20, 360, 4)).toBe(0);
		expect(tabPosition(390, 20, 360, 4)).toBe(3);
	});

	it('lets go when the finger is far above or below', () => {
		expect(escaped(760, 750, 818)).toBe(false);
		expect(escaped(690, 750, 818)).toBe(false);
		expect(escaped(600, 750, 818)).toBe(true);
	});

	it('comes to rest quickly and swings over by a few percent at most', () => {
		for (const spring of [FOLLOW, SETTLE]) {
			const { ms, furthest } = run(0, 3, spring);
			expect(ms).toBeLessThan(800);
			expect(furthest).toBeLessThan(3.12);
		}
	});

	it('does not jump after a pause (slow page change)', () => {
		const { x } = springStep({ x: 0, v: 0 }, 1, 2, SETTLE);
		expect(x).toBeGreaterThan(0);
		expect(x).toBeLessThan(0.3);
	});

	it('gets longer in motion, within limits', () => {
		expect(stretch(0)).toBe(0);
		expect(stretch(-5)).toBeCloseTo(0.15);
		expect(stretch(100)).toBe(0.28);
	});
});
