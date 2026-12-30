import { describe, expect, it } from 'vitest';
import {
	isActive,
	isMoreActive,
	mainNavigation,
	mobileMore,
	mobilePrimary,
	samePage
} from '../../src/lib/navigation.ts';
import { completesSwipe } from '../../src/lib/ui/edge-swipe.ts';

describe('navigation', () => {
	it('shows Übersicht, Buchungen and Konten in the mobile bar', () => {
		expect(mobilePrimary.map((item) => item.label)).toEqual(['Übersicht', 'Buchungen', 'Konten']);
	});

	it('puts every other area behind "Mehr"', () => {
		expect(mobilePrimary.length + mobileMore.length).toBe(mainNavigation.length);
		expect(mobileMore.map((item) => item.href)).toContain('/einstellungen');
	});

	it('marks the active area', () => {
		expect(isActive('/', '/')).toBe(true);
		expect(isActive('/', '/buchungen')).toBe(false);
		expect(isActive('/buchungen', '/buchungen')).toBe(true);
		expect(isActive('/buchungen', '/buchungen/neu')).toBe(true);
		expect(isActive('/buchungen', '/buchungen-archiv')).toBe(false);
	});

	it('marks "Mehr" for all areas behind it', () => {
		expect(isMoreActive('/mehr')).toBe(true);
		expect(isMoreActive('/einstellungen')).toBe(true);
		expect(isMoreActive('/budgets/123')).toBe(true);
		expect(isMoreActive('/konten')).toBe(false);
	});
});

describe('same page', () => {
	const url = (path: string) => new URL(path, 'https://finanzen.example');

	it('compares path and filters', () => {
		expect(samePage(url('/konten'), url('/konten'))).toBe(true);
		expect(samePage(url('/konten?archiv'), url('/konten'))).toBe(false);
		expect(samePage(url('/budgets'), url('/konten'))).toBe(false);
		// a jump inside the page is left to the browser
		expect(samePage(url('/konten'), url('/konten#inhalt'))).toBe(false);
	});
});

describe('swipe from the left edge', () => {
	it('goes back when it is far or fast enough', () => {
		// 390 px wide: 35 % = 136,5 px
		expect(completesSwipe(140, 2_000, 390)).toBe(true);
		expect(completesSwipe(130, 2_000, 390)).toBe(false);
		// 100 px in 150 ms = 0,67 px/ms
		expect(completesSwipe(100, 150, 390)).toBe(true);
		expect(completesSwipe(30, 20, 390)).toBe(false);
	});
});
