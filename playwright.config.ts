import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const BASE_URL = `http://localhost:${PORT}`;
export const AUTH_FILE = 'tests/e2e/.auth/session.json';

/**
 * Smoke tests against the production build with a fresh, empty database.
 * The "setup" project plays the first-run setup once; "mobile" (WebKit – the engine of
 * Safari on the iPhone – in iPhone size) and "desktop" (Chromium) then reuse that login.
 */
export default defineConfig({
	testDir: 'tests/e2e',
	outputDir: 'test-results',
	fullyParallel: false,
	workers: 1,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	// generous limits: the suite shares one server and CI machines can be slow
	timeout: 60_000,
	expect: { timeout: 10_000 },
	reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
	use: {
		baseURL: BASE_URL,
		locale: 'de-DE',
		timezoneId: 'Europe/Berlin',
		trace: 'retain-on-failure',
		// The service worker is covered by offline.spec.ts; everywhere else the tests talk
		// to the server directly, so they never depend on what a worker has stored.
		serviceWorkers: 'block'
	},
	projects: [
		{ name: 'setup', testMatch: /first-run\.setup\.ts/, use: { ...devices['Desktop Chrome'] } },
		{
			name: 'mobile',
			dependencies: ['setup'],
			// Playwright cannot switch WebKit offline while a service worker runs, so the
			// offline test runs in Chromium at iPhone size instead (project below).
			testIgnore: /offline\.spec\.ts/,
			use: { ...devices['iPhone 14'], storageState: AUTH_FILE }
		},
		{
			name: 'mobile-offline',
			dependencies: ['setup'],
			testMatch: /offline\.spec\.ts/,
			use: { ...devices['iPhone 14'], browserName: 'chromium', storageState: AUTH_FILE }
		},
		{
			name: 'desktop',
			dependencies: ['setup'],
			use: {
				...devices['Desktop Chrome'],
				viewport: { width: 1280, height: 800 },
				storageState: AUTH_FILE
			}
		}
	],
	webServer: {
		command: 'rm -rf tests/e2e/.data && npm run build && node build',
		url: `${BASE_URL}/healthz`,
		reuseExistingServer: false,
		timeout: 120_000,
		env: {
			PORT: String(PORT),
			ORIGIN: BASE_URL,
			DATA_DIR: 'tests/e2e/.data/db',
			BACKUP_DIR: 'tests/e2e/.data/backups',
			JOBS_ENABLED: 'false',
			BODY_SIZE_LIMIT: '536870912',
			APP_VERSION: 'e2e'
		}
	}
});
