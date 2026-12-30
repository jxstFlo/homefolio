# syntax=docker/dockerfile:1

# --- 1. Build the app (runs on the build machine's own CPU type, also for multi-arch images) ---
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

# --- 2. Production dependencies for the target CPU type (native modules: SQLite, argon2) ---
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
# --ignore-scripts: better-sqlite3 ships ready-made binaries; without the flag npm would try to compile it.
RUN npm ci --omit=dev --ignore-scripts

# --- 3. Runtime image ---
FROM node:22-bookworm-slim
ARG APP_VERSION=dev
ENV NODE_ENV=production \
	TZ=Europe/Berlin \
	PORT=3000 \
	DATA_DIR=/data \
	BACKUP_DIR=/backups \
	MIGRATIONS_DIR=/app/migrations \
	BODY_SIZE_LIMIT=536870912 \
	APP_VERSION=$APP_VERSION
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY package.json ./
COPY src/lib/db/migrations ./migrations
COPY scripts/reset-password.mjs scripts/restore-backup.mjs ./
COPY --chmod=755 docker/entrypoint.sh ./
RUN mkdir -p /data /backups && chown node:node /data /backups
VOLUME ["/data", "/backups"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
	CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["node", "build"]
