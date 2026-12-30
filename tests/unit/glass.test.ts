import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Safari cannot be told "reduce transparency" in the E2E tests, so this checks the CSS itself:
 * with the setting on (and without backdrop-filter) every glass surface becomes solid.
 */
const css = fs.readFileSync('src/app.css', 'utf8');

function block(start: string): string {
	const from = css.indexOf(start);
	if (from === -1) throw new Error(`missing: ${start}`);
	let depth = 0;
	for (let i = css.indexOf('{', from); i < css.length; i++) {
		if (css[i] === '{') depth++;
		if (css[i] === '}' && --depth === 0) return css.slice(from, i + 1);
	}
	throw new Error(`unclosed: ${start}`);
}

describe('liquid glass fallbacks', () => {
	for (const start of [
		'@media (prefers-reduced-transparency: reduce)',
		'@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))'
	]) {
		it(`${start} makes all glass tokens solid`, () => {
			const rules = block(start);
			expect(rules).toContain('--glass: var(--glass-solid)');
			expect(rules).toContain('--glass-strong: var(--glass-solid)');
			expect(rules).toContain('--glass-sheet: var(--glass-sheet-solid)');
			expect(rules).toContain('--glass-menu: var(--glass-sheet-solid)');
		});
	}

	it('turns the blur off when transparency is reduced', () => {
		const rules = block('@media (prefers-reduced-transparency: reduce)');
		for (const utility of ['.glass,', '.glass-bar,', '.glass-menu,', '.glass-sheet {'])
			expect(rules).toContain(utility);
		expect(rules).toMatch(/backdrop-filter: none/);
		expect(rules).toContain('--glass-tint: var(--surface-2)');
	});

	it('keeps both dark blocks in sync', () => {
		const tokens = (start: string) => block(start).match(/--[\w-]+: [^;]+;/g);
		expect(tokens(":root[data-theme='auto'] {")).toEqual(tokens(":root[data-theme='dark'] {"));
	});

	it('has glass values for light and dark mode', () => {
		for (const theme of [':root {', ":root[data-theme='dark'] {", ":root[data-theme='auto'] {"]) {
			const rules = block(theme);
			for (const token of [
				'--glass:',
				'--glass-strong:',
				'--glass-sheet:',
				'--glass-menu:',
				'--glass-tab:',
				'--glass-edge:'
			])
				expect(rules, `${theme} ${token}`).toContain(token);
		}
	});
});
