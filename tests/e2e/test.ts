import { test as base, expect, type Page } from '@playwright/test';
import { setLanguageSource } from '#lib/i18n/language.ts';

// What the tests compute with the code of the app (dates, names of colours) is compared with the
// German app; it starts in English, see first-run.setup.ts.
setLanguageSource(() => 'de');

/**
 * Like Playwright's `test`, but every `page.goto` waits until the app has started.
 *
 * WebKit reports address changes inside a page (SvelteKit's start-up, tidying up "?ok=1" after
 * saving) as navigations, sometimes a moment late. If such a report of the page we are just
 * leaving "interrupts" the goto, it is simply repeated. Any other interruption still fails:
 * then the app really went somewhere else.
 */
export const test = base.extend<{ page: Page }>({
	page: async ({ page }, use) => {
		const goto = page.goto.bind(page);
		const started = () =>
			page
				.waitForFunction(
					() =>
						document.documentElement.dataset.ready === '1' || !document.getElementById('inhalt'),
					null,
					{ timeout: 10_000 }
				)
				.catch(() => undefined);
		page.goto = async (url, options) => {
			const leaving = page.url();
			for (let attempt = 1; ; attempt++) {
				try {
					const response = await goto(url, options);
					await started();
					return response;
				} catch (error) {
					const by = /interrupted by another navigation to "([^"]+)"/.exec(String(error))?.[1];
					if (attempt === 3 || !by || !URL.canParse(leaving)) throw error;
					if (new URL(by).pathname !== new URL(leaving).pathname) throw error;
					await started();
				}
			}
		};
		await use(page);
	}
});

export { expect };
