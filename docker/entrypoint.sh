#!/bin/sh
# Makes sure the data folders belong to the unprivileged "node" user (they may have been
# created by Docker as root), then starts the app without root rights.
set -e

if [ "$(id -u)" = "0" ]; then
	mkdir -p "$DATA_DIR" "$BACKUP_DIR"
	chown -R node:node "$DATA_DIR" "$BACKUP_DIR"
	exec setpriv --reuid=node --regid=node --init-groups "$@"
fi

exec "$@"
