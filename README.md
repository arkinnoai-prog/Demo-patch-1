# baobao-payments-api

> Dummy repo #1 for the **Ba0Ba0 patch-automation POC**. A small, purpose-built,
> **deliberately vulnerable** payments API. See [`../POC-PLAN.md`](../POC-PLAN.md) §1.

A ~500-LOC Node 20 / Express / TypeScript service backed by PostgreSQL, intended
to be deployed to **Azure Container Apps** (revisions = environments). It plants
two controllable, re-seedable vulnerability classes so the platform can be shown
detecting, patching, testing and deploying a fix end-to-end:

| POC scenario | Class | Channel | What's planted |
|---|---|---|---|
| #1, #7 | **SCA** — vulnerable dependencies | `npm audit`/Trivy | pinned `jsonwebtoken` / `lodash` / `axios` / `moment` / `minimist` / `express` → **dependency-bump PR** (most sinks unreachable → doubles as the **risk-accepted** case) |
| #2 | **SAST** — SQL injection | CodeQL | `GET /api/transactions/search` → **AI code-fix PR** (mandatory human review) |
| #2, #6 | **SAST** — OS command injection | CodeQL | `POST /api/admin/exports` — RCE, CVSS 9.1 → **e-CAB** fast-track |
| #2 | **SAST** — SSRF | CodeQL | `POST /api/admin/fraud-provider/probe` — reaches Azure IMDS |
| #2, #8 | **SAST** — path traversal | CodeQL | `GET /api/receipts?file=` → the **rollback trap** (naive fix breaks a regression test) |
| #2 | **SAST** — weak hash + insecure PRNG | CodeQL | `src/crypto.ts` — the easy, high-confidence AI-fix case |
| — | **Secret** — hardcoded API key | Gitleaks | `FRAUD_API_KEY` in `src/external/fraud.ts` → **rotate + Key Vault + history purge** |
| #3 | **Container** — outdated base image | Trivy | `node:20.11.0-bookworm-slim` in the `Dockerfile` → base-image bump |

The **React web UI** in [`web/`](web/) is its own deliberately vulnerable target
(mirroring `baobao-customer-portal`), and it doubles as the surface that
*demonstrates* the backend findings in a browser:

| POC scenario | Class | Channel | What's planted |
|---|---|---|---|
| #2 | **SAST** — reflected XSS | CodeQL | `Transactions` renders the echoed `status` via `dangerouslySetInnerHTML` |
| #2 | **SAST** — DOM XSS | CodeQL | `Receipts` renders content through outdated `marked` unsanitised |
| — | **Secret** — key in client bundle | Gitleaks | `ANALYTICS_WRITE_KEY` in `web/src/config.ts` |
| #1 | **SCA** — outdated frontend deps | `npm audit` | `axios@0.21.1`, `marked@4.0.0` in `web/package.json` |

**Full detail, CVE IDs, the scenario-coverage map and the expected fixes are in
[`VULNERABILITIES.md`](VULNERABILITIES.md).** Every seeded key is randomly
generated and grants access to nothing; no value in this repo is a real credential.

> ⚠️ Do not deploy this to a public network outside the POC estate. It is
> intentionally insecure and contains no real client data.

## Layout

```
src/
  index.ts        server bootstrap + graceful shutdown
  app.ts          express app wiring (exported for tests)
  config.ts       env config (uses lodash.merge)
  db.ts           pg connection pool
  auth.ts         JWT sign/verify + authenticate middleware (uses jsonwebtoken)
  http.ts         asyncHandler wrapper
  crypto.ts       artifact signing + download tokens ⚠️ weak hash · insecure PRNG
  external/fraud.ts   outbound fraud-scoring call (uses axios) ⚠️ hardcoded API key
  routes/
    health.ts     /healthz, /readyz  (Container Apps probes)
    auth.ts       POST /api/auth/login  → JWT   (parameterized, safe)
    customers.ts  GET  /api/customers/:id        (parameterized, safe)
    transactions.ts  GET /api/transactions/search ⚠️ SQLi  ·  GET /:id (safe)
    payments.ts   POST /api/payments             (parameterized, safe)
    receipts.ts   GET  /api/receipts?file=       ⚠️ path traversal (scenario #8 trap)
    admin.ts      POST /api/admin/exports ⚠️ command injection  ·  /fraud-provider/probe ⚠️ SSRF
db/schema.sql · db/seed.sql   schema + deterministic demo data
receipts/                     receipt artifacts (incl. nested shared/ — load-bearing for the #8 trap)
scripts/seed.ts               seed/reset CLI (uses minimist)
tests/                        DB-free regression suite (Vitest + supertest)
tests/api/                    DB-backed API tests (auto-skip without a database)
web/                          React (Vite + TS) demo UI ⚠️ reflected XSS · DOM XSS · client secret · outdated deps
  src/pages/                  Login, Dashboard, Transactions, Payments, Receipts, Admin
  (built to web/dist and served by the API as static files — one container)
.github/workflows/scan.yml    npm audit + CodeQL + Gitleaks + Trivy (proves every finding)
Dockerfile · docker-compose.yml
```

## Run locally

Everything, including an auto-seeded Postgres, via Docker:

```bash
docker compose up --build
curl http://localhost:3000/healthz
```

Or run the API against your own Postgres:

```bash
cp .env.example .env         # point DATABASE_URL at your DB
npm install
npm run seed                 # apply schema + seed data (add -- --reset to wipe first)
npm run dev                  # or: npm run build && npm start
```

## Run the web UI

In production the UI is built and served by the API from the same origin, so the
whole demo is **one container** — `docker compose up --build`, then open
<http://localhost:3000>.

For frontend development with hot reload, run Vite alongside the API (Vite proxies
`/api` to the API on :3000, so no CORS setup is needed):

```bash
# terminal 1 — the API (needs a Postgres; see above)
npm run dev
# terminal 2 — the UI
cd web && npm install && npm run dev   # opens http://localhost:5173
```

Sign in with a seeded login (below), then each page has a **“load payload”**
button that fills in the SQLi / XSS / traversal / command-injection / SSRF
exploit so you can show each finding in one click.

## Demonstrate the SQL injection

```bash
# 1) Log in as a seeded customer to get a JWT
TOKEN=$(curl -s localhost:3000/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"grace@example.com","password":"demo-pass-grace"}' | jq -r .token)

# 2) Normal use — Grace's own settled transactions only
curl -s "localhost:3000/api/transactions/search?status=settled" \
  -H "authorization: Bearer $TOKEN"

# 3) Injection — the tautology in `status` matches every row, overriding the
#    caller scope: dumps ALL customers' transactions.
curl -s -G "localhost:3000/api/transactions/search" \
  --data-urlencode "status=settled' OR '1'='1" \
  -H "authorization: Bearer $TOKEN"
```

Seeded demo logins (`email` / `password`): `ada@example.com` / `demo-pass-ada`
(admin), `grace@example.com` / `demo-pass-grace`, `alan@example.com` /
`demo-pass-alan`.

## Deploy to Azure

Ready-to-deploy Bicep template + tag-triggered CD. One resource group in
**Southeast Asia (Singapore)**, minimal configuration, ~$18–20/month, shared by
all three demo projects.

```bash
./infra/bootstrap.sh          # one time: creates everything + wires GitHub OIDC
git tag v1.0.0 && git push origin v1.0.0    # every deploy after that
```

**Full runbook: [`DEPLOYMENT.md`](DEPLOYMENT.md)** — what gets created, costs,
adding demo projects #2/#3, rollback, and teardown.

> **Note on scanning:** in the Ba0Ba0 architecture GitHub does *not* detect
> vulnerabilities — the client's own tooling scans the deployed app and uploads
> findings to the Ba0Ba0 control plane. `.github/workflows/scan.yml` is therefore
> **manual-only** (`workflow_dispatch`) and never runs on a push; `deploy.yml` is
> the only automatic workflow.

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | watch-mode dev server (ts-node-dev) |
| `npm run build` / `npm start` | compile to `dist/` / run compiled |
| `npm test` | Vitest suite (DB-free tests always run; DB-backed API tests auto-skip without a database) |
| `npm run test:api` | DB-backed API tests only (needs a seeded DB, e.g. `docker compose up`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run seed [-- --reset]` | apply schema + seed data |
| `npm run audit` | `npm audit` over production deps |
