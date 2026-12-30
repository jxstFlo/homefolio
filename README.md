# Homefolio

A self-hosted finance app for one person: household budget and portfolio in one place. It is made for
the iPhone as a home screen app and also works in any current desktop browser.

You enter all accounts and transactions yourself. There is no connection to a bank and no import of
bank statements.

<p>
  <img src="docs/screenshots/overview.jpg" width="24%" alt="Overview with net worth and budgets">
  <img src="docs/screenshots/bookings.jpg" width="24%" alt="List of transactions">
  <img src="docs/screenshots/portfolio.jpg" width="24%" alt="Portfolio with value over time">
  <img src="docs/screenshots/insights.jpg" width="24%" alt="Regions of the ETFs held">
</p>

The screenshots show invented demo data.

## What it does

- Accounts: checking, savings, fixed deposits, credit cards, cash, loans and real assets
- Transactions with categories, split amounts, templates, standing orders and monthly budgets
- New transactions can be entered offline and are sent later
- Portfolio: shares, funds, bonds, crypto and metals, with savings plans, dividends and returns
- ETF look-through by region, country, sector and currency, and a rebalancing calculator
- Estimate of German taxes on investment income
- Reports, goals, notifications, daily backups, export as CSV and JSON
- App lock with passkeys (Face ID), privacy mode that hides amounts
- English and German

Limits: one user, amounts in euros, time zone Europe/Berlin, tax rules for Germany only.

## Quick start

You need Git and Docker with Docker Compose 2.5 or newer.

```bash
git clone https://github.com/jxstFlo/homefolio.git
cd homefolio
docker compose up -d --build
```

The first build takes a few minutes. Then open <http://localhost:3000> on the same computer and set a
password.

To use the app on a phone it needs an address with HTTPS. This and updates, backups and a forgotten
password are described in [docs/installation.md](docs/installation.md).

## Data and connections

All data stays in one SQLite database on your server. There is no telemetry. The app connects to the
outside only for these purposes:

| Purpose | Service | Default |
| --- | --- | --- |
| Daily prices and exchange rates | Yahoo Finance, European Central Bank | on, can be switched off |
| Holdings of your ETFs | iShares, Xtrackers | off |
| Notifications (end-to-end encrypted) | push service of the device maker | off |

## Development

Node 22 is required.

```bash
npm ci --ignore-scripts
npm run seed   # demo data in ./data, password: demo-password
npm run dev
```

Checks: `npm run lint`, `npm run check`, `npm run test` and `npm run test:e2e` (Playwright, needs
`npx playwright install`). How the code is organised: [docs/architecture.md](docs/architecture.md).
Comments in the code are English; some names, addresses and test data are German.

## License

[MIT](LICENSE). Material by others is listed in [THIRD_PARTY.md](THIRD_PARTY.md).
Security problems: see [SECURITY.md](SECURITY.md).

## Please note

- The software comes without warranty. Check important figures yourself.
- It gives no tax or investment advice.
- Do not make it openly reachable from the internet. Use it in your home network or through a VPN.

Concept, UX, testing and hosting by me. Code written with AI assistance.
