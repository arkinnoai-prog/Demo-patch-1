# BaoBao demo — payments API + web UI. Deploy target: Azure Container Apps.
# Multi-stage build; the runtime image runs as the non-root `node` user on Node 20
# and serves both the JSON API and the built React UI from a single container.
#
# ⚠️  DELIBERATE VULNERABILITY — outdated container base image (CWE-1104).
#     Seeded finding for the CONTAINER channel (POC scenario #3).
#
# The base is pinned to node:20.11.0-bookworm-slim (January 2024) rather than the
# current 20.x. Trivy's image scan reports two distinct layers of findings against
# it: CVEs in the bundled Node runtime itself (CVE-2024-27982 HTTP request
# smuggling via obs-fold headers, CVE-2024-27983 HTTP/2 stream DoS, CVE-2024-22019
# chunked-encoding DoS) and CVEs in the Debian bookworm packages frozen into that
# snapshot (openssl, glibc, zlib, libexpat, perl).
#
# Remediation channel is a mechanical base-image bump — no LLM needed — which is
# the third of the five channels POC-PLAN §1 wants exercised, and it lives here so
# that de-scoping `baobao-batch-worker` (the §10 de-scope lever) does not remove
# the container scenario from the demo.
#
# Expected remediation: bump both stages to a current 20.x tag (node:20.19-bookworm-slim
# or later) and re-scan; the acceptance criterion in POC-PLAN §2 is 0 criticals.
# The mature form pins by digest (node:20.19.0-bookworm-slim@sha256:...) so the
# base cannot drift underneath a passing scan.

# ── Stage 1: build the API (TypeScript -> dist) ──────────────────────────────
FROM node:20.11.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ── Stage 2: build the React UI (Vite -> web/dist) ───────────────────────────
FROM node:20.11.0-bookworm-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json* ./
RUN npm install
COPY web/ ./
RUN npm run build

# ── Stage 3: slim runtime (prod deps only) ───────────────────────────────────
FROM node:20.11.0-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=web /web/dist ./web/dist
COPY db ./db
COPY receipts ./receipts
# POST /api/admin/exports writes here as the unprivileged runtime user.
RUN mkdir -p /app/exports && chown -R node:node /app/exports
USER node
EXPOSE 3000
# Container Apps liveness — hits the dependency-free /healthz endpoint.
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
