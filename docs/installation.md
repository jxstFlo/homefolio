# Installation

You need a computer or server that is always on, with Git and Docker with Docker Compose 2.5 or newer.
Run all commands in the folder of the project.

## 1. Start

```bash
git clone https://github.com/jxstFlo/homefolio.git
cd homefolio
docker compose up -d --build
```

After about 30 seconds `docker compose ps` shows `(healthy)`. Open <http://localhost:3000> on the same machine
and set a password. Do this right away: until then, anyone who can open the address can set it.

The app starts in English. German can be chosen under **More → Settings → Language**.

## 2. Use it from other devices

The port is only reachable from the machine itself. Other devices need an address with HTTPS; without HTTPS,
passkeys, offline use and notifications do not work.

1. Put a reverse proxy or the HTTPS function of your VPN in front of `http://127.0.0.1:3000`. Do not open a
   port in your router. The app is not built to be openly reachable from the internet.
2. Copy the template: `cp .env.example .env`
3. Enter the address in `.env`, with `https://` and without `/` at the end:

   ```
   ORIGIN=https://homefolio.example.com
   ```

4. Start again: `docker compose up -d --build`

| Setting | Meaning | Default |
| --- | --- | --- |
| `ORIGIN` | Address you open the app with, including the port if it has one | `http://localhost:3000` |
| `HOMEFOLIO_PORT` | Port on the machine, reachable from this machine only | `3000` |

If saving fails with "Cross-site POST form submissions are forbidden", `ORIGIN` is not exactly the address in
the browser.

**iPhone:** open the address in Safari, then **Share → Add to Home Screen**. Notifications only work in the app
on the home screen.

## 3. Update

```bash
git pull
docker compose up -d --build
```

The database is backed up and migrated on start. Then close the app on the phone completely and open it again.

## 4. Backups

The app makes a backup every night and keeps it for 30 days. The files lie in the volume `homefolio_backups`,
on the same disk as the data. Keep copies elsewhere: **More → Settings → Backup** downloads one, encrypted with
your app password. A copy of the whole folder:

```bash
docker compose cp app:/backups ./homefolio-backups
```

These files are not encrypted.

**Never run `docker compose down -v` or delete the volumes.** This deletes the data and the backups.

### Restore

If the app still opens: **More → Settings → Backup → Restore backup**.

If it no longer starts:

```bash
docker compose stop app
docker compose run --rm app node restore-backup.mjs
```

This lists the backups, the newest first. The script answers in German: "in Ordnung" means intact, "beschädigt"
means damaged, "mit Passwort geschützt" means protected with a password. Restore one by its name, then start the
app:

```bash
docker compose run --rm app node restore-backup.mjs finanzen-auto-2026-12-24_03-00-00.db
docker compose up -d
```

The previous database is not deleted. It is moved to a folder `beiseite-...` in the data volume.

A downloaded copy (`.db.verschluesselt`) has to be put with the others first. The script then asks for the app
password of the day you downloaded it.

```bash
docker compose cp <file> app:/backups/
```

## 5. Forgot the password

```bash
docker compose exec app node reset-password.mjs
docker compose restart app
```

This removes the login and all passkeys, but no financial data. Open the app right away and set a new password.
The restart also ends a lock after too many failed attempts.

## 6. iOS Shortcuts

With an access key, an iOS Shortcut can add transactions, for example by voice or after a payment with the
phone. Create the key under **More → Settings → Shortcuts**. It is shown only once.

Every request needs the header `Authorization: Bearer fin_...`. The answer is one sentence of plain text.
Paths and field names are German:

| Request | Purpose |
| --- | --- |
| `POST /api/kurzbefehl/buchung` | add one transaction |
| `GET /api/kurzbefehl/kategorien` | names of the categories, one per line |
| `GET /api/kurzbefehl/konten` | names of the accounts, one per line |
| `POST /api/kurzbefehl/zahlungen` | add card payments from a list |

Fields of `buchung`, as JSON text:

| Field | Meaning |
| --- | --- |
| `betrag` | amount, required, for example `12.50` |
| `kategorie` | name of the category |
| `empfaenger` | payee |
| `konto` | name of the account; without it the default account |
| `notiz` | note |
| `art` | `ausgabe` (expense, default) or `einnahme` (income) |

`zahlungen` expects JSON with one field `zahlungen`. Its text has one payment per line: time in ISO 8601, amount,
card and merchant, separated by semicolons.

```
2026-12-24T10:15:00+01:00;€12.50;Example Card;Corner Café
```

The same list may be sent again and again; every line is booked only once. What the app cannot assign waits
under **Transactions** until you check it.

## 7. If something does not work

| Problem | What to do |
| --- | --- |
| The app does not open | `docker compose ps` and `docker compose logs --tail 30` |
| `port is already allocated` | set another `HOMEFOLIO_PORT` in `.env` |
| The page opens, but nothing can be saved | check `ORIGIN`, see section 2 |
| Settings show a failed task | the message there names the reason; prices are tried again the next day |
