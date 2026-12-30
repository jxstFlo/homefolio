import { vi } from 'vitest';

// The app starts in English. The unit tests compare German texts and amounts, as they did before
// there was a second language, so for them German is the default; tests for English say so with
// inLanguage('en', …).
vi.mock('../../src/lib/i18n/language.ts', async (original) => ({
	...(await original<typeof import('../../src/lib/i18n/language.ts')>()),
	DEFAULT_LANGUAGE: 'de'
}));
await import('../../src/lib/server/language.ts');
