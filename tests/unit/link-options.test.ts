import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

// SvelteKit 3 replaced these two by data-sveltekit-reset and silently ignores the old names in
// production: "Ältere Buchungen laden" and the period switches jumped to the top of the page.
it('uses no link options that SvelteKit no longer knows', () => {
	const files = fs
		.readdirSync('src', { recursive: true, encoding: 'utf8' })
		.filter((file) => file.endsWith('.svelte') || file.endsWith('.html'))
		.filter((file) =>
			/data-sveltekit-(noscroll|keepfocus)/.test(fs.readFileSync(path.join('src', file), 'utf8'))
		);
	expect(files).toEqual([]);
});
