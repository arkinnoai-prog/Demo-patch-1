# Deployment — Ba0Ba0 demo estate (Azure)

Ready-to-deploy template for the demo projects. One resource group in
**Southeast Asia (Singapore)**, minimal configuration, tag-and-go deploys.

---

## 1. How this fits the Ba0Ba0 flow

```
  Client's own security tools  ──scan the DEPLOYED app──►  findings
                                                             │
                                                    upload to Ba0Ba0
                                                             │
              Ba0Ba0 control plane: severity · ticket · verification
                                                             │
                                              (manual) fix the code
                                                             │
                              push a tag  ──►  GitHub Actions (deploy.yml)
                                                             │
                                            Azure Container Apps (this doc)
                                                             │
                                             client re-tests the deployed app
```

**GitHub does not detect vulnerabilities here.** Its only jobs are to host the
code and run the deployment. `scan.yml` exists for reference but is
**manual-only** (`workflow_dispatch`) and never runs on a push.

---

## 2. What gets created

One resource group: **`rg-baobao-demo-sea`** in **`southeastasia`** — the closest
Azure region to Singapore (it is physically *in* Singapore).

| Resource | Purpose | SKU | ~Cost/mo |
|---|---|---|---|
| Log Analytics workspace | Container Apps logs | PerGB2018, 1 GB/day cap | ~$0–2 |
| Container Registry | holds the images | **Basic** | ~$5 |
| Container Apps environment | shared runtime | Consumption | $0 (pay per use) |
| PostgreSQL Flexible Server | shared DB (one database per project) | **Burstable B1ms**, 32 GB | ~$13 |
| Container App × 1 | this project (API + web UI, one image) | 0.25 vCPU / 0.5 GiB, **scale 0→1** | ~$0 idle |
| | | **Total** | **~$18–20** |

Apps **scale to zero**, so an idle estate costs essentially just the database and
registry. First request after idle pays a few seconds of cold start — the right
trade for a showcase.

### Adding demo projects #2 and #3

They share this resource group. For each:

1. Add its database name to the `databaseNames` array in
   [`infra/main.bicep`](infra/main.bicep) (the `postgres` module).
2. Copy the `paymentsApi` module block, changing `appName`, `image`, `targetPort`
   and the database in the connection string.
3. Re-run the deploy — shared resources are idempotent and are not recreated.

---

## 3. One-time setup

Requires: Azure CLI logged in (`az login`) with rights to create a resource group
and an app registration.

```bash
npm ci                  # the seed step needs devDependencies (ts-node)
./infra/bootstrap.sh
```

That script does everything and ends with a **working, seeded app**:

1. preflight (`az`, `openssl`, login) and resource-provider registration,
2. generates the Postgres password + JWT secret, and detects your public IP,
3. deploys the estate from [`infra/main.bicep`](infra/main.bicep) (~5–8 min) —
   the app starts on a placeholder image,
4. builds the real image in ACR (API + React UI) and **redeploys with it**, which
   is also what switches the health probes on,
5. seeds the database (schema + demo data),
6. creates the **OIDC** app registration + federated credential — **no secret is
   ever stored in GitHub** — and grants `Contributor` **scoped to the resource
   group only**,
7. sets the six GitHub Actions variables (via `gh`, or prints them to paste),
8. verifies `/healthz` answers.

**Re-running is safe.** It redeploys the same estate and rotates the Postgres
password and JWT secret. That rotation cannot break anything, because the server
password and the app's `DATABASE_URL` are written from the same value in one
deployment. Pin them if you'd rather they didn't change:

```bash
POSTGRES_ADMIN_PASSWORD='…' JWT_SECRET='…' ./infra/bootstrap.sh
```

> ⚠️ Save the Postgres admin password it prints at the end. It is not recoverable.

> The two `@secure()` parameters (`postgresAdminPassword`, `paymentsApiJwtSecret`)
> are deliberately absent from [`infra/main.parameters.json`](infra/main.parameters.json)
> so no secret is ever committed. `bootstrap.sh` supplies them on the command line.
> A bare `az deployment sub create` with only the parameters file will therefore
> prompt for them — that is intended, not a bug.

### Seeding the database manually

`bootstrap.sh` seeds automatically. Run this only if it reported the seed was
skipped (no public IP detected, or `node_modules` missing).

The app starts fine unseeded — `/healthz` has no database dependency and `SELECT 1`
succeeds against an empty database, so **CI goes green while every `/api` route
500s** with `relation "customers" does not exist`. If the UI logs in but nothing
loads, this is why.

Your workstation's IP must be allowed through the Postgres firewall (bootstrap adds
it; otherwise add it with `az postgres flexible-server firewall-rule create`):

```bash
DATABASE_URL='postgresql://baobao:<password>@<server>.postgres.database.azure.com:5432/payments?sslmode=verify-full' \
  npm run seed
```

> **On `sslmode`:** Azure PostgreSQL requires TLS. We use `verify-full` (full
> certificate verification) rather than `require`, because `node-postgres`
> currently treats `require` as an alias for `verify-full` but has announced it
> will move to weaker libpq semantics in a future major — being explicit keeps the
> behaviour stable. Azure's certificate chains to a publicly-trusted root that
> Node already bundles, so no CA file is needed. If you ever hit a certificate
> error, `sslmode=no-verify` still encrypts but skips verification — use it to
> diagnose, not as the permanent setting.

---

## 4. Deploying

**Tag and go** — the normal path:

```bash
git tag v1.0.1
git push origin v1.0.1
```

**Or manually:** Actions → *deploy* → **Run workflow**.

Each run builds the image **inside ACR** (`az acr build`, so no Docker
credentials touch the runner), deploys a new Container Apps revision, shifts 100%
of traffic to it, and **smoke-tests `/healthz`** — a failed smoke test fails the
deploy rather than going quietly green. The app URL is printed in the run summary.

Images are tagged with the git tag or short SHA, never only `:latest`, so every
deployment is traceable to an exact image.

### Rollback

```bash
az containerapp ingress traffic set \
  --name ca-baobao-payments-api-demo -g rg-baobao-demo-sea \
  --revision-weight <previous-revision>=100
```

Revisions are retained, so rollback is a traffic shift — no rebuild.

---

## 5. Required GitHub configuration

Repository **variables** (not secrets — these are identifiers). `bootstrap.sh`
sets them for you:

| Variable | Example |
|---|---|
| `AZURE_CLIENT_ID` | app registration app id |
| `AZURE_TENANT_ID` | directory (tenant) id |
| `AZURE_SUBSCRIPTION_ID` | subscription id |
| `AZURE_RESOURCE_GROUP` | `rg-baobao-demo-sea` |
| `AZURE_REGISTRY_NAME` | `crbaobaodemo…` |
| `AZURE_CONTAINER_APP` | `ca-baobao-payments-api-demo` |

Plus a GitHub **Environment** named `demo` (the OIDC federated credential is
bound to it).

---

## 6. Deliberate demo-scope simplifications

Called out so nobody mistakes them for oversights. Each is a conscious trade for
a cheap, fast, disposable estate:

| Choice | Why | Production would |
|---|---|---|
| Postgres **public access** + "allow Azure services" | avoids a VNet; Container Apps can reach it | private endpoint in a VNet |
| ACR **admin user** enabled | simplest image pull | managed identity + `AcrPull` role |
| **Scale to zero**, max 1 replica | free when idle | min replicas ≥ 1, autoscale rules |
| Secrets as **Container Apps secrets** | no extra service | Azure Key Vault + CSI |
| **No custom domain / WAF** | not needed to showcase | Front Door / App Gateway + WAF |
| Single environment (`demo`) | one estate to run and tear down | test → staging → prod |

> The **application itself is deliberately vulnerable** — that is its purpose (see
> [`VULNERABILITIES.md`](VULNERABILITIES.md)). Do not expose this estate to a
> production network or put real data in it.

---

## 7. Teardown

```bash
az group delete --name rg-baobao-demo-sea --yes --no-wait
```

Everything lives in the one resource group, so that removes the entire estate and
stops all cost.
