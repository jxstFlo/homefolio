# Security

## Reporting a problem

Please report security problems privately: open the **Security** tab of this repository and choose
**Report a vulnerability**. Do not describe the problem in a public issue, and never send real
financial data or a copy of your database.

This is a private hobby project. There is no guaranteed response time, and only the latest version
gets fixes.

## How the app is meant to be run

- For one person, in a home network or behind a VPN. It is not built to be openly reachable from the
  internet.
- With HTTPS as soon as it is used from another device. Passkeys, offline use and notifications need it.
- The supplied `docker-compose.yml` binds the port to `127.0.0.1` only.
- Set the password right after the first start: until then, anyone who can open the address can set it.

## What protects the data

- Password hashed with argon2id, passkeys (WebAuthn), five failed attempts lock the login for 15 minutes
- Session cookies with `HttpOnly` and `SameSite=Lax`, over HTTPS also `Secure`
- App lock after a selectable time, enforced by the server and not only by the page
- Content security policy without scripts from other servers
- The container drops all capabilities except four that the start script needs; the app itself runs as an
  unprivileged user

## What does not

- The database and the automatic backups on the server are **not encrypted**. Protect the server and its
  disk. Backups downloaded in the app are encrypted with the app password.
- CSV and JSON exports are not encrypted.
- The privacy mode only hides amounts on the screen. The app lock is what withholds data.
