# Architecture

Homefolio is one container: a SvelteKit app with a Node server, a SQLite database and scheduled tasks in
the same process.

```
 phone, computer (browser or home screen app)
        |
        |  HTTPS, home network or VPN
        v
 reverse proxy on the server
        |
        |  127.0.0.1:3000
        v
 app: pages, /api, scheduled tasks ---> optional: prices, exchange rates, ETF holdings, push
        |
        v
 SQLite  /data/finanzen.db              backups  /backups
```

The database file, cookies, paths and the names of backups contain the German word "finanzen", the former
name of the app. Existing installations depend on these names, so they stay.

## Technology

TypeScript, Svelte 5 and SvelteKit (`adapter-node`), Tailwind CSS, SQLite in WAL mode with
`better-sqlite3` and Drizzle, zod for all input, Apache ECharts for charts, Vitest and Playwright for tests.

## Folders

| Folder | Content |
| --- | --- |
| `src/lib/money/` | Types and arithmetic for amounts, quantities and prices |
| `src/lib/domain/` | Rules without framework or database: balances, budgets, standing orders, returns, taxes |
| `src/lib/db/` | Drizzle schema, client, migrations, backups |
| `src/lib/server/` | Login, sessions, settings; `services/` reads and writes the database |
| `src/lib/prices/`, `src/lib/fund-data/` | One adapter per external source |
| `src/lib/i18n/` | All texts of the interface in German and English |
| `src/lib/components/ui/` | Building blocks of the interface |
| `src/lib/ui/`, `src/lib/offline/` | Behaviour in the browser: gestures, sheets, offline queue |
| `src/routes/` | Pages and `/api` |
| `src/jobs/` | Scheduled tasks |
| `src/service-worker.ts` | Offline pages and notifications |
| `tests/` | `unit/`, `e2e/` and invented data in `fixtures/` |

## Money

- Amounts are integers in cents. Floating point numbers are never used for money.
- Quantities are BigInt in 10⁻¹⁸ units, stored as text. Prices are BigInt in 10⁻¹² euros.
- All calculations go through `src/lib/money/`.
- Balances are always calculated from the transactions. Daily snapshots only serve the charts.

## Server first, with an offline queue

- The server is the only source of truth. Editing and deleting need a connection.
- New transactions can be entered offline. They wait in IndexedDB and are sent to `/api/transactions` later.
- Every record has a UUID (version 7) that can be created on the device. The server books an id only once,
  so sending twice does no harm.
- The service worker keeps the pages that were opened last. If the app lock is on, it keeps no pages with
  data, only the lock screen and an entry form.

## Forms and sheets

Forms are SvelteKit form actions and work without JavaScript as well. In the app they open as bottom sheets:
`openSheet()` preloads the page of the form and shows its component above the current page. Opened directly,
the same address is a normal page.

## Login

- One user, created on the first visit. The password is hashed with argon2id; passkeys are optional.
- Sessions live in the database and last 90 days after the last use.
- With the app lock, `src/hooks.server.ts` checks every request: locked sessions get the lock screen or
  status 423.
- Access keys for iOS Shortcuts only work for `/api/kurzbefehl/*`. They can add transactions and read the
  names of categories and accounts, but no balances.

## Scheduled tasks

Times are in the time zone Europe/Berlin. Missed runs are made up for when the app starts. Every task can run
twice without booking twice.

| Task | Time | Purpose |
| --- | --- | --- |
| `recurring:run` | daily 00:15 | book standing orders, savings plans and interest, or ask first |
| `backup:daily` | daily 03:00 | consistent copy of the database, kept for 30 days |
| `funds:monthly` | 2nd of the month 04:20 | holdings of ETFs, only if switched on |
| `fx:daily` | weekdays 17:00 | exchange rates of the European Central Bank |
| `prices:daily` | weekdays 22:30 | closing prices |
| `snapshots:daily` | daily 23:45 | value of all accounts |
| `notify:run` | every 15 minutes, 7 to 22 | notifications |

## Taxes

`src/lib/domain/tax*.ts` estimates German tax on investment income: first in, first out, partial exemption of
funds, allowance and the assumed yearly fund income (Vorabpauschale). The rate for that income is published
every January and is listed in `BASE_RATES_BP`; a missing year can be entered in the app. Nothing is booked.

## Backups

- A backup is made every day and before every database migration. A file gets its final name only after the
  integrity check has passed.
- Downloads are encrypted with the app password (scrypt, AES-256-GCM), see
  `src/lib/server/backup-crypto.ts`. The same format is read by `scripts/restore-backup.mjs`; change both
  together.
- The app reports on its main pages when a backup is missing or older than 36 hours.

## Conventions

- Imports from `src/lib` use `#lib/...` with the file extension.
- Colours, font sizes and radii come from the tokens in `src/app.css`.
- Texts belong in `src/lib/i18n/`, in both languages. A test checks this.
- Server code gets the database as a parameter, so it can be tested with a temporary one.
- After a change to `src/lib/db/schema.ts`, `npm run db:generate` creates the migration. It runs when the app
  starts.
