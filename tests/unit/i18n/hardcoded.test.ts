import { describe, expect, it } from 'vitest';
import { NEVER } from '../../i18n/never.ts';
import { scanFile, scanSvelte, scanTypeScript, sourceFiles } from '../../i18n/scan.ts';

describe('texts outside the language files', () => {
	const found = new Map(sourceFiles().map((file) => [file, scanFile(file)]));

	it('no file contains one', () => {
		const problems = [...found]
			.filter(([file]) => !(file in NEVER))
			.flatMap(([file, texts]) => texts.map(({ line, text }) => `${file}:${line} – „${text}“`));
		expect(problems, 'Diese Texte gehören nach src/lib/i18n/').toEqual([]);
	});

	it('the list of exceptions names no file that needs none', () => {
		const done = Object.keys(NEVER).filter((file) => !found.get(file)?.length);
		expect(done, 'Bitte aus tests/i18n/never.ts nehmen').toEqual([]);
	});

	it('are found in every place where the app shows them', () => {
		const texts = scanSvelte(`<script lang="ts">
	import Button from './Button.svelte'; // Kommentar zählt nicht
	const label = $derived(open ? 'Schließen' : \`Noch \${days} Tage\`);
	console.log('Start der App');
</script>
<!-- Kommentar -->
<Button class="flex items-center" title="Neue Buchung" onclick={() => toast('Gespeichert')}>
	speichern {count} {#if done}fertig{/if}
	{@const hint = 'Bitte wählen'}
</Button>`);
		expect(texts.map(({ line, text }) => `${line} ${text}`)).toEqual([
			'3 Schließen',
			'3 Noch',
			'3 Tage',
			'7 Neue Buchung',
			'7 Gespeichert',
			'8 speichern',
			'8 fertig',
			'9 Bitte wählen'
		]);
	});

	it('names, codes and English messages for developers are no texts, a German one is', () => {
		expect(
			scanTypeScript(`
type Kind = 'Einnahme';
throw new RangeError('Invalid ISO date');
headers.set('Content-Type', 'text/html');
throw new Error('Kein Kurs für diesen Tag');
if (event.key === 'Escape' || unit === 'ArrowDown') zone = 'Europe/Berlin';
const css = 'flex min-h-tap w-full'; const title = 'Homefolio';`)
		).toEqual([{ line: 5, text: 'Kein Kurs für diesen Tag' }]);
	});
});
