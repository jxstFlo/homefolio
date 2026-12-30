import { t } from '#lib/i18n/appearance/index.ts';

/**
 * The accent colour of the app (settings: `accent_color`). One picked colour becomes a small
 * palette for light and dark mode. Every value is moved towards black or white until text stays
 * readable, so even an unfortunate choice works.
 * Colours with a meaning (plus, minus, warning) never change.
 */
export interface AccentPreset {
	name: string;
	/** What is saved; null = the default from app.css. */
	value: string | null;
	/** The dot in the settings. */
	color: string;
}

export const ACCENT_PRESETS: readonly AccentPreset[] = [
	{
		get name() {
			return t.blue;
		},
		value: null,
		color: '#0a6fe0'
	},
	{
		get name() {
			return t.indigo;
		},
		value: '#6a5cf0',
		color: '#6a5cf0'
	},
	{
		get name() {
			return t.violet;
		},
		value: '#a855f7',
		color: '#a855f7'
	},
	{
		get name() {
			return t.pink;
		},
		value: '#e0459b',
		color: '#e0459b'
	},
	{
		get name() {
			return t.turquoise;
		},
		value: '#1fa2b8',
		color: '#1fa2b8'
	},
	{
		get name() {
			return t.graphite;
		},
		value: '#8e8e93',
		color: '#8e8e93'
	}
];

export const ACCENT_PATTERN = /^#[0-9a-f]{6}$/;

interface AccentTones {
	/** Text, symbols and lines. */
	accent: string;
	/** Filled controls and the text on them. */
	fill: string;
	onFill: string;
	/** Quiet ground of badges and chips. */
	soft: string;
	/** Selected entry on glass. */
	glass: string;
}

type Rgb = readonly [number, number, number];
const WHITE = '#ffffff';
const BLACK = '#000000';
/** `fg` of the light mode: text on light fills. */
const INK = '#1d1d1f';
/** The grounds with the least contrast that accent text lies on (surface-2, in sheets too). */
const LIGHT_GROUND = '#e6e6eb';
const DARK_GROUND = '#39393c';
/** Cards in dark sheets: a filled button has to stand out from them. */
const DARK_CARD = '#2c2c2e';
const READABLE = 4.5;

const parse = (hex: string): Rgb => [
	parseInt(hex.slice(1, 3), 16),
	parseInt(hex.slice(3, 5), 16),
	parseInt(hex.slice(5, 7), 16)
];

function luminance(hex: string): number {
	const [r, g, b] = parse(hex).map((value) => {
		const v = value / 255;
		return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio of two colours (WCAG 2), 1 to 21. */
export function contrast(a: string, b: string): number {
	const [x, y] = [luminance(a), luminance(b)];
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** `share` of 256 parts of `target` mixed into the colour. */
function mix(color: string, target: string, share: number): string {
	const to = parse(target);
	const channels = parse(color).map((v, i) => Math.round(v + ((to[i] - v) * share) / 256));
	return `#${channels.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Moves a colour only as far towards black or white as needed. */
function shift(color: string, target: string, fits: (color: string) => boolean): string {
	for (let share = 0; share < 256; share++) {
		const candidate = mix(color, target, share);
		if (fits(candidate)) return candidate;
	}
	return target;
}

function lightTones(color: string): AccentTones {
	const softOf = (accent: string) => mix(WHITE, accent, 30);
	const accent = shift(
		color,
		BLACK,
		(c) => contrast(c, LIGHT_GROUND) >= READABLE && contrast(c, softOf(c)) >= READABLE
	);
	return { accent, fill: accent, onFill: WHITE, soft: softOf(accent), glass: accent };
}

function darkTones(color: string): AccentTones {
	const softOf = (accent: string) => mix(BLACK, accent, 60);
	const accent = shift(
		color,
		WHITE,
		(c) => contrast(c, DARK_GROUND) >= READABLE && contrast(c, softOf(c)) >= READABLE
	);
	// Yellow and other light colours keep their glow and get dark text; the rest gets white text.
	const isLight = contrast(color, WHITE) < 2.5;
	const fill = isLight
		? color
		: shift(
				shift(color, WHITE, (c) => contrast(c, DARK_CARD) >= 2.8),
				BLACK,
				(c) => contrast(c, WHITE) >= READABLE
			);
	return {
		accent,
		fill,
		onFill: isLight ? INK : WHITE,
		soft: softOf(accent),
		glass: mix(accent, WHITE, 48)
	};
}

export function accentPalette(color: string): { light: AccentTones; dark: AccentTones } {
	return { light: lightTones(color), dark: darkTones(color) };
}

/** The variables app.css reads instead of its own blue; none for the default. */
function accentVariables(color: string | null): [name: string, value: string][] {
	if (!color || !ACCENT_PATTERN.test(color)) return [];
	return Object.entries(accentPalette(color)).flatMap(([theme, tones]) =>
		(Object.entries(tones) as [keyof AccentTones, string][]).map(
			([tone, value]): [string, string] => [`--user-${tone.toLowerCase()}-${theme}`, value]
		)
	);
}

/** Inline style for <html> in the page the server sends. */
export function accentStyle(color: string | null): string {
	return accentVariables(color)
		.map(([name, value]) => `${name}:${value};`)
		.join('');
}

/** Shows a colour on the open page at once (null = the default). */
export function applyAccent(color: string | null): void {
	const root = document.documentElement;
	// one by one: open sheets keep their own style on <html>
	for (const name of [...root.style].filter((name) => name.startsWith('--user-')))
		root.style.removeProperty(name);
	for (const [name, value] of accentVariables(color)) root.style.setProperty(name, value);
	// charts read the colours only when they draw: this tells them to do it again
	const mark = color ?? '';
	if ((root.dataset.accent ?? '') !== mark) root.dataset.accent = mark;
}

/** Which colour with a meaning a picked colour could be mistaken for. */
export function similarMeaning(color: string): string | null {
	const [r, g, b] = parse(color);
	const max = Math.max(r, g, b);
	const span = max - Math.min(r, g, b);
	if (span < 64) return null; // almost grey
	const sector = max === r ? (g - b) / span : max === g ? 2 + (b - r) / span : 4 + (r - g) / span;
	const hue = (sector * 60 + 360) % 360;
	if (hue >= 345 || hue < 18) return t.redMeaning;
	if (hue < 55) return t.orangeMeaning;
	if (hue >= 90 && hue < 165) return t.greenMeaning;
	return null;
}
