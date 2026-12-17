# syntax=docker/dockerfile:1

# The build output and every runtime dependency are plain JavaScript, so the
# install and build stages run on the build machine's own platform
# ($BUILDPLATFORM) and only the small runtime stage is per-architecture.
# This keeps multi-arch (amd64 + arm64) builds fast: no npm under emulation.

FROM --platform=$BUILDPLATFORM node:24-alpine AS build-base
WORKDIR /app

# `npm install`, not `npm ci`: package-lock.json is generated on Windows and
# can miss Linux-only optional native deps (rollup/esbuild musl builds), which
# `npm ci`'s strict sync check rejects.
FROM build-base AS deps
COPY package.json package-lock.json ./
RUN npm install --no-audit --no-fund

FROM build-base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM build-base AS prod-deps
COPY package.json package-lock.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3300 \
    DATA_DIR=/app/data \
    PUID=1000 \
    PGID=1000

# su-exec: drops from root to PUID:PGID in the entrypoint (tiny, no setuid).
RUN apk add --no-cache su-exec

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY package.json LICENSE ./
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/entrypoint.sh

# Groups are stored in /app/data/groups.json; mount a volume or host folder
# there. The entrypoint starts as root only to hand that directory to
# PUID:PGID, then runs the app as that user. See docker/entrypoint.sh.
RUN mkdir -p /app/data

EXPOSE 3300
VOLUME ["/app/data"]
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]

# 127.0.0.1, not localhost: localhost can resolve to IPv6 ::1 in the container.
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health >/dev/null 2>&1 || exit 1

CMD ["node", "dist/server/index.js"]
