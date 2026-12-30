import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	ACCENT_PRESETS,
	accentPalette,
	accentStyle,
	contrast,
	similarMeaning
} from '#lib/ui/accent.ts';

const css = fs.readFileSync('src/app.css', 'utf8');

/** Colours people may pick although they fit badly: extremes, neon, almost grey, very dark. */
const DIFFICULT = [
	'#000000',
	'#ffffff',
	'#808080',
	'#ffff00',
	'#00ff00',
	'#00ffff',
	'#0000ff',
	'#ff00ff',
	'#ff0000',
	'#120025',
	'#fffbe6',
	'#7f7f00'
];

/** An even grid through all colours. */
const GRID = [0, 51, 102, 153, 204, 255].flatMap((r, _, steps) =>
	steps.flatMap((g) =>
		steps.map((b) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`)
	)
);
const ALL = [...ACCENT_PRESETS.map((preset) => preset.color), ...DIFFICULT, ...GRID];

/** Everything accent text lies on: page, cards, cards in sheets, pressed rows. */
const LIGHT_GROUNDS = ['#ffffff', '#f3f3f6', '#f2f2f7', '#e6e6eb'];
const DARK_GROUNDS = ['#000000', '#1a1a1c', '#2c2c2e', '#39393c'];

describe('contrast', () => {
	it('follows the WCAG formula', () => {
		expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
		// (1 + 0.05) / (0.2158605 + 0.05)
		expect(contrast('#808080', '#ffffff')).toBeCloseTo(3.949, 3);
		expect(contrast('#ffffff', '#808080')).toBeCloseTo(3.949, 3);
	});
});

describe('accent palette', () => {
	const worst = (check: (color: string) => number) => Math.min(...ALL.map(check));

	it('keeps accent text readable on every ground, whatever was picked', () => {
		expect(
			worst((color) =>
				Math.min(...LIGHT_GROUNDS.map((g) => contrast(accentPalette(color).light.accent, g)))
			)
		).toBeGreaterThanOrEqual(4.5);
		expect(
			worst((color) =>
				Math.min(...DARK_GROUNDS.map((g) => contrast(accentPalette(color).dark.accent, g)))
			)
		).toBeGreaterThanOrEqual(4.5);
	});

	it('keeps accent text readable on its own soft tint', () => {
		for (const theme of ['light', 'dark'] as const) {
			expect(
				worst((color) => {
					const { accent, soft } = accentPalette(color)[theme];
					return contrast(accent, soft);
				}),
				theme
			).toBeGreaterThanOrEqual(4.5);
		}
	});

	it('keeps the text on filled buttons readable and the button itself visible', () => {
		for (const [theme, ground] of [
			['light', '#e6e6eb'],
			['dark', '#2c2c2e']
		] as const) {
			expect(
				worst((color) => {
					const { fill, onFill } = accentPalette(color)[theme];
					return contrast(fill, onFill);
				}),
				theme
			).toBeGreaterThanOrEqual(4.5);
			expect(
				worst((color) => contrast(accentPalette(color)[theme].fill, ground)),
				theme
			).toBeGreaterThanOrEqual(2.8);
		}
	});

	it('leaves a colour that already fits as it is', () => {
		expect(accentPalette('#0062cc').light.accent).toBe('#0062cc');
		expect(accentPalette('#c9a7ff').dark.accent).toBe('#c9a7ff');
	});

	it('puts dark text on light fills in dark mode instead of dulling the colour', () => {
		const { fill, onFill } = accentPalette('#ffd60a').dark;
		expect(fill).toBe('#ffd60a');
		expect(onFill).toBe('#1d1d1f');
	});
});

describe('accent on the page', () => {
	it('blue is the default and needs no style of its own', () => {
		expect(ACCENT_PRESETS[0]).toMatchObject({ name: 'Blau', value: null });
		expect(accentStyle(null)).toBe('');
	});

	it('sets every variable the stylesheet reads', () => {
		const style = accentStyle('#9333ea');
		const read = new Set([...css.matchAll(/var\((--user-[\w-]+)/g)].map((match) => match[1]));
		expect(read.size).toBe(10);
		for (const name of read) expect(style).toMatch(new RegExp(`${name}:#[0-9a-f]{6};`));
	});

	it('ignores anything that is not a colour', () => {
		expect(accentStyle('red;background:url(x)')).toBe('');
	});
});

describe('colours with a meaning', () => {
	it('names the meaning a picked colour could be mistaken for', () => {
		expect(similarMeaning('#ff3b30')).toBe('Rot für Minus und Löschen');
		expect(similarMeaning('#ff9500')).toBe('Orange für Warnungen');
		// yellow rings next to orange ones are hard to tell apart
		expect(similarMeaning('#ffd60a')).toBe('Orange für Warnungen');
		expect(similarMeaning('#34c759')).toBe('Grün für Plus');
	});

	it('says nothing for other colours and for greys', () => {
		for (const color of ['#0062cc', '#9333ea', '#30b0c7', '#8a8585', '#000000', '#ffffff'])
			expect(similarMeaning(color), color).toBeNull();
	});

	it('none of the suggested colours looks like one of them', () => {
		for (const preset of ACCENT_PRESETS)
			expect(similarMeaning(preset.color), preset.name).toBeNull();
	});
});
