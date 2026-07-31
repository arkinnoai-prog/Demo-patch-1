# System Overview — `baobao-payments-api`

> Dummy repo **#1** of the Ba0Ba0 patch-automation POC. This document explains
> **what the system is, what it does, and how it works** — the architecture,
> request flow, data model, the deliberately-seeded vulnerabilities, and how this
> repo fits into the larger Ba0Ba0 patch pipeline.
>
> Companion docs: [`../README.md`](../README.md) (how to run) ·
> [`../VULNERABILITIES.md`](../VULNERABILITIES.md) (the vulnerability contract) ·
> [`../../POC-PLAN.md`](../../POC-PLAN.md) (the overall POC plan).

---

## 1. What it is

`baobao-payments-api` is a small, self-contained **payments API** — a Node 20 /
Express / TypeScript service backed by PostgreSQL. It is **not** a real product;
it is a **purpose-built, deliberately vulnerable target application** used to
demonstrate the Ba0Ba0 platform detecting, patching, testing and deploying a fix
end-to-end.

It ships with a small **React web UI** (in [`../web/`](../web/), Vite + TypeScript)
that the API serves as static files from the same origin — so the whole thing is
one container and one deploy. The UI is both a way to *show* the backend
vulnerabilities in a browser (each page has a one-click exploit payload) and a
deliberately vulnerable target in its own right (reflected + DOM XSS, a secret in
the client bundle, outdated frontend deps — see [`../VULNERABILITIES.md`](../VULNERABILITIES.md)
§10–§12).

It exists so the demo can answer *"can the platform actually remediate real
vulnerabilities in a real app on real Azure infrastructure?"* — using
vulnerabilities we can **pin, patch reproducibly, and re-seed** for every demo,
rather than an uncontrollable third-party vulnerable app.

**Deploy target:** Azure Container Apps, where **revisions act as environments**
(`test` → `staging` → `production`).

---

## 2. What it does

A minimal but realistic payments domain: authenticate a customer, look up
customers and transactions, and record a payment after a fraud check.

| Method & path | Purpose | Auth | Notes |
|---|---|---|---|
| `GET /healthz` | Liveness probe | — | dependency-free |
| `GET /readyz` | Readiness probe | — | verifies DB connectivity |
| `POST /api/auth/login` | Exchange email + demo password for a JWT | — | parameterized query (safe) |
| `GET /api/customers/:id` | Fetch a customer | Bearer JWT | parameterized (safe) |
| `GET /api/transactions/search?status=` | List the **caller's** transactions by status | Bearer JWT | ⚠️ **deliberate SQL injection** |
| `GET /api/transactions/:id` | Fetch one transaction | Bearer JWT | parameterized (safe) |
| `POST /api/payments` | Fraud-check, then record a transaction | Bearer JWT | parameterized (safe) |
| `GET /api/receipts?file=` | Fetch a stored receipt artifact | Bearer JWT | ⚠️ **path traversal** (scenario #8 trap) |
| `POST /api/admin/exports` | Generate + gzip a settlement CSV | Bearer JWT + `admin` | ⚠️ **command injection** (scenario #6 e-CAB) |
| `POST /api/admin/fraud-provider/probe` | Reachability-check a candidate provider URL | Bearer JWT + `admin` | ⚠️ **SSRF** |

The core payment routes use parameterized SQL — the safe routes exist partly as a
**contrast** that makes the injected `/search` route stand out. The `/receipts`
and `/admin` routes carry the additional seeded SAST findings (path traversal,
command injection, SSRF) plus the weak-crypto helpers in `src/crypto.ts`; the full
set and its scenario mapping is in [`../VULNERABILITIES.md`](../VULNERABILITIES.md) §0.

---

## 3. How it works — architecture

### 3.1 Components and responsibilities

```
src/
  index.ts          process bootstrap: build app, listen on PORT, graceful SIGTERM/SIGINT shutdown
  app.ts            Express wiring: middleware chain, mounts routers, 404 + central error handler
  config.ts         typed config resolved from env over defaults (uses lodash.merge)
  db.ts             single pg connection Pool + assertDbReachable() for readiness
  auth.ts           signToken() + authenticate middleware (JWT via jsonwebtoken)
  http.ts           asyncHandler() — forwards async route errors to Express
  logger.ts         tiny JSON structured logger
  external/fraud.ts outbound fraud-scoring call (uses axios); local stub when no provider set
  routes/
    health.ts       /healthz, /readyz
    auth.ts         POST /api/auth/login
    customers.ts    GET  /api/customers/:id
    transactions.ts GET  /api/transactions/search (vulnerable) + GET /:id (safe)
    payments.ts     POST /api/payments
db/
  schema.sql        table definitions
  seed.sql          deterministic demo data (fixed UUIDs, repeatable)
scripts/seed.ts     seed/reset CLI (uses minimist)
tests/              Vitest suites (DB-free) + tests/api (DB-backed, auto-skip without a DB)
.github/workflows/scan.yml   SCA (npm audit) + SAST (CodeQL) — proves the findings
Dockerfile · docker-compose.yml   container image + local Postgres+API stack
```

### 3.2 Request lifecycle

```mermaid
flowchart LR
  C[Client] -->|HTTPS| I[Container Apps ingress]
  I --> A[Express app.ts]
  A --> M[cors → json body parser → request logger]
  M --> AU{authenticate<br/>JWT valid?}
  AU -->|no| E401[401]
  AU -->|yes, sets req.auth| H[route handler]
  H --> DB[(PostgreSQL)]
  H -.->|POST /api/payments| F[axios → fraud service / local stub]
  H --> R[JSON response]
  H -->|throws| ERR[central error handler → 500]
```

1. The request hits the Container Apps ingress and reaches the Express app.
2. Global middleware runs: CORS, JSON body parsing (256 kb cap), request logging.
3. Protected routes run the `authenticate` middleware, which verifies the
   `Authorization: Bearer <jwt>` token and attaches the caller's claims to
   `req.auth` (or returns `401`).
4. The route handler runs its SQL against the Postgres pool (and, for payments,
   calls the fraud service via `axios`), then returns JSON.
5. Any thrown/rejected handler is routed through `asyncHandler` to the central
   error handler, which returns a `500` and logs it.

### 3.3 Authentication flow

```mermaid
sequenceDiagram
  participant C as Client
  participant API as payments-api
  participant DB as PostgreSQL
  C->>API: POST /api/auth/login {email, password}
  API->>DB: SELECT ... FROM customers WHERE email = $1
  DB-->>API: row (role, password_demo)
  API-->>C: { token: JWT(sub, email, role) }
  Note over C,API: subsequent calls send Authorization: Bearer <token>
  C->>API: GET /api/transactions/search  (+ Bearer)
  API->>API: authenticate → verify JWT → req.auth.sub
  API->>DB: query scoped to req.auth.sub
```

JWTs are signed with a shared secret (`JWT_SECRET`) and carry `sub` (customer
id), `email`, and `role`. The credential check is **demo-only** (a plaintext
`password_demo` column); in the real platform, user auth is Entra ID SSO at the
Ba0Ba0 control-plane layer, not here.

### 3.4 Data model

```
customers ──1:N──> transactions
    │
    └───1:N──> payment_methods
```

| Table | Key columns |
|---|---|
| `customers` | `id` (uuid), `email` (unique), `full_name`, `role` (`customer`\|`admin`), `password_demo`, `created_at` |
| `transactions` | `id` (uuid), `customer_id` → customers, `amount`, `currency`, `status` (`settled`\|`declined`\|`refunded`\|`pending`), `created_at` |
| `payment_methods` | `id` (uuid), `customer_id` → customers, `brand`, `last4`, `created_at` |

Seed data uses **fixed UUIDs** so demos and generated tests are repeatable
(three customers: Ada/admin, Grace, Alan; four transactions).

---

## 4. The deliberate vulnerabilities

**Nine** seeded findings across **four** detection channels (SCA, SAST, secret,
container), chosen so this one repo exercises every POC-PLAN §2 scenario and every
remediation channel. Full CVE IDs, severities, the scenario-coverage map and
expected fixes are in [`../VULNERABILITIES.md`](../VULNERABILITIES.md) — the two
originals are summarised below; §3–§8 there cover command injection, SSRF, path
traversal, weak crypto, the hardcoded secret and the outdated base image.

### 4.1 SCA — pinned vulnerable dependencies (scenario #1)

Six direct dependencies are pinned to known-vulnerable versions
(`jsonwebtoken`, `lodash`, `axios`, `moment`, `express` → high; `minimist` →
critical). Each is genuinely imported, so it is a real dependency the code
relies on. **SCA tooling flags them by installed version** — this is what drives
the *dependency-bump* remediation channel (mostly a mechanical semver bump).

### 4.2 SAST — SQL injection (scenario #2)

`GET /api/transactions/search` builds its SQL by **string concatenation** of the
untrusted `status` query parameter:

```
WHERE customer_id = '<caller>' AND status = '<user input>'
```

- The `customer_id` half is **scoped to the authenticated principal**
  (`req.auth.sub`) — trusted, not injectable.
- The `status` half is the **only** injectable value. A tautology
  (`?status=settled' OR '1'='1`) makes the whole `WHERE` clause true, overriding
  the caller scope and returning **every customer's** rows.

This is detected by **CodeQL `js/sql-injection`** and drives the **AI code-fix**
remediation channel (with mandatory human review — logic changes never
auto-merge). The expected fix is a parameterized query; a red→green security
test proves it.

---

## 5. How it runs and deploys

- **Locally:** `docker compose up --build` starts Postgres (auto-seeded from
  `db/`) plus the API. See [`../README.md`](../README.md).
- **Container image:** multi-stage `Dockerfile` (build with dev deps → slim
  runtime with prod deps only), runs as the non-root `node` user, honors `PORT`,
  and exposes a dependency-free `/healthz` for the liveness probe.
- **Azure Container Apps:** deployed as a container app where each **revision is
  an environment**. The estate is defined **in this repo** as Bicep under
  [`../infra/`](../infra/): multi-revision mode is set in
  [`../infra/modules/container-app.bicep`](../infra/modules/container-app.bicep)
  and the traffic shift is performed by
  [`../.github/workflows/deploy.yml`](../.github/workflows/deploy.yml). Azure auth
  uses OIDC federated credentials — no long-lived secrets in GitHub. Full runbook:
  [`../DEPLOYMENT.md`](../DEPLOYMENT.md).

---

## 6. How this repo fits the Ba0Ba0 pipeline

This repo is a **target** the platform acts on. It does not contain the control
plane, the GitHub App, the approval gates, or the AI patch agent — those live in
Ba0Ba0 itself. This repo's job is simply to **be a realistic, scannable,
deployable app with controllable vulnerabilities**.

```mermaid
flowchart TD
  subgraph This[baobao-payments-api - this repo]
    V[vulnerable code + pinned deps]
    S[scan.yml: npm audit + CodeQL]
  end
  V --> S
  S -->|findings| BB[Ba0Ba0 control plane]
  BB --> RT{strategy router}
  RT -->|dependency CVE| DB[dependency-bump PR]
  RT -->|SQL injection| AI[AI code-fix PR + human review]
  DB --> G1[Gate 1: code review]
  AI --> G1
  G1 --> G2[Gate 2: CAB / e-CAB]
  G2 --> DEP[deploy: test → staging → production]
  DEP --> EV[evidence: red→green tests, logs, audit trail]
```

1. `scan.yml` runs SCA + SAST and surfaces findings (in the full POC these are
   ingested by Ba0Ba0; here the workflow is self-contained so the repo is
   scannable standalone).
2. Ba0Ba0's strategy router sends dependency CVEs down the **mechanical
   dependency-bump** path and the SQL-injection down the **AI code-fix** path.
3. A generated patch opens a **real PR** against this repo.
4. Human approval gates (code review → CAB → business sign-off) block the
   deployment until released from the Ba0Ba0 UI.
5. On approval, the patched revision is promoted `test → staging → production`,
   with a red→green security test as the evidence the fix works.

---

## 7. Tech stack

| Layer | Choice |
|---|---|
| Runtime | Node 20 |
| Language | TypeScript 5.5 (strict) |
| Web framework | Express 4 |
| Frontend | React 18 + Vite (in `web/`), served by the API as static files ⚠️ own seeded vulns |
| Database | PostgreSQL (via `pg`) |
| Auth | JWT (`jsonwebtoken`) — demo credentials; Entra ID SSO in the real platform |
| Validation | Zod |
| Tests | Vitest + supertest |
| Container | Docker (multi-stage), Docker Compose for local dev |
| Scanning | `npm audit` (SCA) + CodeQL (SAST) + Gitleaks (secret) + Trivy (container) |
| Deploy target | Azure Container Apps (revisions = environments) |

---

## 8. Current status

**Implemented — testing pending.** The application, the React web UI, the seeded
findings across four channels and both tiers, the container/compose setup, the
seed CLI, the four-channel scan workflow, and the baseline test suites are in
place and run locally (backend `npm run typecheck` + `npm test` pass; the web UI
builds and its `npm audit` reports the planted findings; SPA serving and the
path-traversal / weak-crypto / forged-admin-token paths are runtime-verified).
Full POC-level verification
(the platform-driven scan → patch → gated deploy flow, materialized red→green
security tests, and CI in the live Azure estate) is **still to be done** as part
of the wider Ba0Ba0 build.
