import Database from 'better-sqlite3';
import { expect, test } from './test.ts';
import { downloadBackup, hasHorizontalOverflow, toast } from './helpers.ts';

/** Changes the test database directly: a failed night or a month without a copy cannot be clicked. */
function sql(statement: string, ...values: unknown[]) {
	const db = new Database('tests/e2e/.data/db/finanzen.db', { fileMustExist: true, timeout: 5000 });
	try {
		db.prepare(statement).run(...values);
	} finally {
		db.close();
	}
}

const clear = () => {
	sql("DELETE FROM job_runs WHERE job = 'backup:daily' AND status = 'error'");
	sql("DELETE FROM settings WHERE key LIKE 'backup_copy%'");
	sql('UPDATE users SET created_at = ?', new Date().toISOString());
};
test.beforeEach(clear);
test.afterEach(clear);

test('a failed backup shows on the main screens until a new one works', async ({ page }, info) => {
	await page.goto('/');
	await expect(page.getByTestId('backup-notice')).toHaveCount(0);

	// one second ahead, so that no backup of an earlier test counts as newer
	sql(
		"INSERT INTO job_runs (id, job, started_at, finished_at, status, message) VALUES (?, 'backup:daily', ?, ?, 'error', 'database or disk is full')",
		`e2e-${info.project.name}-${Date.now()}`,
		new Date(Date.now() + 1000).toISOString(),
		new Date(Date.now() + 1000).toISOString()
	);
	for (const path of ['/', '/buchungen', '/konten', '/mehr']) {
		await page.goto(path);
		await expect(page.getByTestId('backup-notice')).toContainText('Sicherung fehlgeschlagen');
		await expect(page.getByTestId('backup-notice')).toContainText('Speicher auf dem Server');
	}
	expect(await hasHorizontalOverflow(page)).toBe(false);

	await page.getByTestId('backup-notice').getByRole('link').click();
	await expect(page).toHaveURL('/einstellungen#datensicherung');
	await expect(page.getByRole('alert').filter({ hasText: 'fehlgeschlagen' })).toBeInViewport();
	await page.waitForTimeout(1100);
	await page.getByRole('button', { name: 'Jetzt sichern' }).click();
	await expect(toast(page)).toContainText('Sicherung erstellt');
	await expect(page.getByRole('alert').filter({ hasText: 'fehlgeschlagen' })).toHaveCount(0);
	await page.goto('/');
	await expect(page.getByTestId('backup-notice')).toHaveCount(0);
});

test('monthly reminder for a copy: later, download, switch off', async ({ page }) => {
	const monthsAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
	const notice = page.getByTestId('backup-notice');
	const lastCopy = () =>
		sql(
			"INSERT OR REPLACE INTO settings (key, value) VALUES ('backup_copy_at', ?)",
			JSON.stringify(monthsAgo)
		);
	sql('UPDATE users SET created_at = ?', monthsAgo);
	// a current backup, so that only the copy is missing
	await page.goto('/einstellungen');
	await page.getByRole('button', { name: 'Jetzt sichern' }).click();
	await expect(toast(page)).toContainText('Sicherung erstellt');

	await page.goto('/konten');
	await expect(notice).toContainText('Zeit für eine Kopie');
	const later = notice.getByRole('button', { name: 'Später' });
	const box = (await later.boundingBox())!;
	expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
	await later.click();
	await expect(notice).toHaveCount(0);

	sql("DELETE FROM settings WHERE key = 'backup_copy_snoozed_at'");
	lastCopy();
	await page.goto('/konten');
	await notice.getByRole('link').click();
	await expect(page).toHaveURL('/einstellungen#datensicherung');
	const download = await downloadBackup(page);
	expect(download.suggestedFilename()).toMatch(/^finanzen-manuell-.*\.db\.verschluesselt$/);
	// the row follows a moment after the download (it showed a date 40 days ago before)
	const today = new Intl.DateTimeFormat('de-DE', {
		timeZone: 'Europe/Berlin',
		day: '2-digit',
		month: '2-digit',
		year: 'numeric'
	}).format(new Date());
	await expect(page.getByTestId('backup-copy')).toContainText(today);
	await page.goto('/konten');
	await expect(notice).toHaveCount(0);

	lastCopy();
	await page.goto('/einstellungen');
	await page.getByTestId('copy-reminder').getByRole('switch').click();
	await expect(toast(page)).toContainText('Gespeichert');
	await page.goto('/konten');
	await expect(notice).toHaveCount(0);
});
