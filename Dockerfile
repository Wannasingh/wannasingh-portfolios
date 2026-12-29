# Base stage for shared settings
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS base
WORKDIR /app

# 1. Install Dependencies
FROM base AS deps
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

# 2. Build & Test Stage
FROM base AS tester
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Note: Next.js build might require environment variables. 
# We generally set standard ones here, but secrets must be passed at build time or runtime.
ENV NEXT_TELEMETRY_DISABLED 1
RUN npm ci
# Typecheck, lint, Vitest unit tests (with coverage for SonarQube)
RUN npx tsc --noEmit
RUN npm run lint
RUN npm run test:ci
# Production dependencies must have no high or critical advisories.
RUN npm audit --omit=dev --audit-level=high

# 3. Production Builder
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED 1
ENV JWT_SECRET="dummy_secret_for_build"
# PF-26: rewrites (/api/v1, /media) are fixed at build time; "api" is the Rust API
# service in the same compose project, reachable only inside that network.
ARG BACKEND_URL=http://api:8080
ENV BACKEND_URL=$BACKEND_URL
RUN npm ci
RUN npm run build

# 3. Production Image
FROM base AS runner
WORKDIR /app

# Patch the pinned Alpine base (Trivy: busybox CVEs fixed after the digest was taken) and
# drop the package managers bundled with the node image: the server only runs
# `node server.js`, and npm's own dependencies (tar, ...) were most of the image's CVEs.
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg

ENV NODE_ENV production
# Server components read BACKEND_URL at runtime (features/*/api.server.ts); without it they
# fall back to 127.0.0.1:8080, which is nothing inside this container.
ARG BACKEND_URL=http://api:8080
ENV BACKEND_URL=$BACKEND_URL
ENV NEXT_TELEMETRY_DISABLED 1

# Don't run as root
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 --ingroup nodejs nextjs

# Copy allowed public files and built assets
COPY --from=builder /app/public ./public

# Automatically leverage output traces to reduce image size
# https://nextjs.org/docs/advanced-features/output-file-tracing
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

ENV PORT 3000
# set hostname to localhost
ENV HOSTNAME "0.0.0.0"

CMD ["node", "server.js"]