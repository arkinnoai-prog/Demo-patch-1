#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Ba0Ba0 demo estate — ONE-TIME bootstrap.
#
# Provisions the estate, builds and deploys the first image, seeds the database,
# and wires GitHub → Azure with OIDC (no stored secrets). Ends with a working app.
#
#   ./infra/bootstrap.sh
#
# Safe to re-run: it redeploys the same estate and re-seeds. Re-running ROTATES
# the Postgres password and the JWT secret unless you pin them:
#
#   POSTGRES_ADMIN_PASSWORD='...' JWT_SECRET='...' ./infra/bootstrap.sh
#
# That rotation is safe by construction — the database password and the app's
# DATABASE_URL are set from the same variable in a single deployment, so they
# cannot drift apart.
#
# Prerequisites: az CLI logged in (`az login`) with rights to create a resource
# group and an app registration. `gh` is optional — without it the script prints
# the GitHub variables for you to paste.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

# ── Configuration ────────────────────────────────────────────────────────────
NAME_PREFIX="${NAME_PREFIX:-baobao}"
ENVIRONMENT="${ENVIRONMENT:-demo}"
LOCATION="${LOCATION:-southeastasia}"          # Singapore
GITHUB_REPO="${GITHUB_REPO:-arkinnoai-prog/Demo-patch-1}"
APP_REGISTRATION_NAME="${APP_REGISTRATION_NAME:-sp-${NAME_PREFIX}-github-deploy}"
RESOURCE_GROUP="${RESOURCE_GROUP:-icompaz-patch}"
IMAGE_TAG="${IMAGE_TAG:-bootstrap}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

# Prevent MSYS from rewriting arguments that look like POSIX paths but are not
# (role-assignment scopes, ACR image refs). File paths are converted explicitly
# via winpath() instead.
export MSYS_NO_PATHCONV=1

# `az acr build` streams the remote build log, which contains non-ASCII characters
# (e.g. ✓). On Windows the CLI defaults to the legacy console codepage and dies with
# "'charmap' codec can't encode character". Force UTF-8 for the CLI's Python I/O.
export PYTHONIOENCODING=utf-8

# Git Bash / MSYS on Windows hands POSIX paths (/c/foo) to a native Windows az.exe,
# which reads them as C:\c\foo and fails. Convert file paths for the CLI.
# On Linux/macOS cygpath does not exist and the path is returned unchanged.
# Note: callers must also set MSYS_NO_PATHCONV=1 so MSYS does not mangle non-path
# arguments that merely look like paths (e.g. /subscriptions/... role scopes).
winpath() {
  if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi
}

say()  { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
ok()   { printf '  \033[1;32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[1;33m!\033[0m %s\n' "$*"; }
die()  { printf '\n\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# Retry helper — Entra/Graph object creation is eventually consistent, so calls
# made immediately after `az ad app create` routinely fail for a few seconds.
retry() {
  local attempts="$1" delay="$2"; shift 2
  local n=1
  until "$@"; do
    if [ "$n" -ge "$attempts" ]; then return 1; fi
    n=$((n + 1))
    sleep "$delay"
  done
}

# ── 0. Preflight ─────────────────────────────────────────────────────────────
say "Preflight"
command -v az >/dev/null      || die "az CLI not found. Install it first."
command -v openssl >/dev/null || die "openssl not found (used to generate secrets)."
az account show >/dev/null 2>&1 || die "Not logged in to Azure. Run: az login"

SUBSCRIPTION_ID="$(az account show --query id -o tsv)"
TENANT_ID="$(az account show --query tenantId -o tsv)"
ok "Subscription: $(az account show --query name -o tsv) (${SUBSCRIPTION_ID})"
ok "Tenant:       ${TENANT_ID}"
ok "Region:       ${LOCATION}"

say "Registering required resource providers (no-op if already registered)"
for ns in Microsoft.App Microsoft.ContainerRegistry Microsoft.DBforPostgreSQL \
          Microsoft.OperationalInsights Microsoft.Insights; do
  az provider register --namespace "$ns" --wait >/dev/null 2>&1 || true
  ok "$ns"
done

# ── 1. Secrets ───────────────────────────────────────────────────────────────
# Generated unless supplied. Both the server password and the app's DATABASE_URL
# come from this one value in a single deployment, so they always match.
say "Preparing deployment secrets"
if [ -n "${POSTGRES_ADMIN_PASSWORD:-}" ]; then
  ok "Using POSTGRES_ADMIN_PASSWORD from the environment"
else
  POSTGRES_ADMIN_PASSWORD="$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | head -c 24)Aa1!"
  warn "Generated a new Postgres admin password (printed at the end — save it)"
fi
JWT_SECRET="${JWT_SECRET:-$(openssl rand -hex 32)}"
ok "JWT signing secret ready"

# Operator IP, so the one-time seed can reach Postgres through its firewall.
OPERATOR_IP="$(curl -fsS --max-time 10 https://api.ipify.org 2>/dev/null || echo '')"
if [ -n "$OPERATOR_IP" ]; then
  ok "Operator IP ${OPERATOR_IP} will be allowed through the Postgres firewall"
else
  warn "Could not determine your public IP — the seed step will be skipped"
fi

# ── 2. Deploy the estate (phase 1: infrastructure, placeholder image) ────────
say "Deploying infrastructure — creates resource group ${RESOURCE_GROUP}"
echo "  Takes ~5-8 minutes, mostly PostgreSQL. The app starts on a placeholder image."
DEPLOY_NAME="${NAME_PREFIX}-${ENVIRONMENT}-$(date +%Y%m%d%H%M%S)"
az deployment sub create \
  --name "$DEPLOY_NAME" \
  --location "$LOCATION" \
  --template-file "$(winpath "${SCRIPT_DIR}/main.bicep")" \
  --parameters "$(winpath "${SCRIPT_DIR}/main.parameters.json")" \
  --parameters \
      namePrefix="$NAME_PREFIX" \
      environmentName="$ENVIRONMENT" \
      location="$LOCATION" \
      postgresAdminPassword="$POSTGRES_ADMIN_PASSWORD" \
      paymentsApiJwtSecret="$JWT_SECRET" \
      operatorIpAddress="$OPERATOR_IP" \
      resourceGroupName="$RESOURCE_GROUP" \
  --output none
ok "Infrastructure deployed"

# Read the typed deployment outputs rather than guessing with `list [0]`, which
# would bind the wrong app once demo projects #2/#3 share this resource group.
dep_output() {
  az deployment sub show --name "$DEPLOY_NAME" --query "properties.outputs.$1.value" -o tsv
}
REGISTRY_NAME="$(dep_output registryName)"
REGISTRY_SERVER="$(dep_output registryLoginServer)"
CONTAINER_APP="$(dep_output paymentsApiName)"
POSTGRES_FQDN="$(dep_output postgresFqdn)"
APP_URL="$(dep_output paymentsApiUrl)"
ok "Registry:      ${REGISTRY_NAME}"
ok "Container app: ${CONTAINER_APP}"
ok "Postgres:      ${POSTGRES_FQDN}"

# ── 3. Build the first image and deploy it (phase 2) ─────────────────────────
say "Building the application image in ACR"
echo "  Builds the API and the React UI into a single image. Takes ~3-5 minutes."
# --no-logs is deliberate, not a convenience. Streaming the remote build log makes
# the CLI crash on Windows: colorama wraps stdout and re-encodes it as cp1252, so
# the ✓ characters in the build output raise UnicodeEncodeError
# (colorama/ansitowin32.py -> encodings/cp1252.py). PYTHONUTF8/PYTHONIOENCODING do
# not help because colorama re-wraps the stream after Python has configured it.
# The build itself is unaffected — it runs server-side — so we queue it without
# streaming and poll the run to completion instead, which is also what makes the
# success/failure check explicit rather than inferred from the client's exit code.
# With --no-wait the CLI emits the run id only on stderr ("Queued a build with ID:
# cm5") and prints nothing to stdout, so --query runId yields an empty string.
# Capture the combined output and parse the id out of it.
BUILD_OUTPUT="$(az acr build \
  --registry "$REGISTRY_NAME" \
  --image "payments-api:${IMAGE_TAG}" \
  --image "payments-api:latest" \
  --file "$(winpath "${REPO_ROOT}/Dockerfile")" \
  "$(winpath "${REPO_ROOT}")" \
  --no-logs --no-wait 2>&1 || true)"
BUILD_RUN_ID="$(printf '%s\n' "$BUILD_OUTPUT" \
  | grep -oE 'Queued a build with ID: [A-Za-z0-9]+' | awk '{print $NF}' | tail -1)"

if [ -z "$BUILD_RUN_ID" ]; then
  warn "Could not queue the ACR build. CLI output:"
  printf '%s\n' "$BUILD_OUTPUT" | tail -15
  die "Image build could not be started."
fi
echo "  Queued run ${BUILD_RUN_ID}; waiting for it to finish…"
BUILD_STATUS=""
for _ in $(seq 1 120); do   # up to ~20 minutes
  BUILD_STATUS="$(az acr task show-run --registry "$REGISTRY_NAME" \
      --run-id "$BUILD_RUN_ID" --query status -o tsv 2>/dev/null || echo '')"
  case "$BUILD_STATUS" in
    Succeeded) break ;;
    Failed|Canceled|Error|Timeout)
      warn "Build ${BUILD_RUN_ID} ended with status: ${BUILD_STATUS}"
      warn "Inspect it with: az acr task logs -r ${REGISTRY_NAME} --run-id ${BUILD_RUN_ID}"
      die "Image build failed." ;;
  esac
  sleep 10
done
[ "$BUILD_STATUS" = "Succeeded" ] || die "Build ${BUILD_RUN_ID} did not finish in time (last status: ${BUILD_STATUS:-unknown})."
ok "Image built: ${REGISTRY_SERVER}/payments-api:${IMAGE_TAG}"

say "Redeploying with the real image (enables the health probes)"
az deployment sub create \
  --name "${DEPLOY_NAME}-app" \
  --location "$LOCATION" \
  --template-file "$(winpath "${SCRIPT_DIR}/main.bicep")" \
  --parameters "$(winpath "${SCRIPT_DIR}/main.parameters.json")" \
  --parameters \
      namePrefix="$NAME_PREFIX" \
      environmentName="$ENVIRONMENT" \
      location="$LOCATION" \
      postgresAdminPassword="$POSTGRES_ADMIN_PASSWORD" \
      paymentsApiJwtSecret="$JWT_SECRET" \
      operatorIpAddress="$OPERATOR_IP" \
      resourceGroupName="$RESOURCE_GROUP" \
      paymentsApiImage="${REGISTRY_SERVER}/payments-api:${IMAGE_TAG}" \
  --output none
ok "Application deployed"

# ── 4. Seed the database ─────────────────────────────────────────────────────
if [ -n "$OPERATOR_IP" ]; then
  say "Seeding the database (schema + demo data)"
  if [ -d "${REPO_ROOT}/node_modules" ]; then
    # `cd` rather than `npm --prefix`: npm is a native Windows binary under Git
    # Bash, so a POSIX --prefix (/c/...) is read as C:\c\... and the package.json
    # is not found. Changing directory in the subshell avoids path translation.
    if (
      cd "$REPO_ROOT" &&
      DATABASE_URL="postgresql://baobao:${POSTGRES_ADMIN_PASSWORD}@${POSTGRES_FQDN}:5432/payments?sslmode=verify-full" \
        npm run seed
    ); then
      ok "Database seeded"
    else
      warn "Seed failed — run it manually (see DEPLOYMENT.md)"
    fi
  else
    warn "node_modules missing — run 'npm ci' then re-run the seed command in DEPLOYMENT.md"
  fi
else
  warn "Skipping seed (no operator IP). See DEPLOYMENT.md for the manual command."
fi

# ── 5. OIDC identity for GitHub Actions ──────────────────────────────────────
# Entirely OPTIONAL and entirely non-fatal. It wires GitHub's tag-push deploys.
# It needs (a) permission to register an Entra app and (b) Owner or User Access
# Administrator to create the role assignment — neither of which is required to
# deploy and run the app. By this point the app is already live and seeded, so a
# failure here must never abort the run. Skip it entirely with SKIP_OIDC=1.
OIDC_READY=true
setup_oidc() {
  say "Configuring GitHub → Azure OIDC (no stored secrets)"
  CLIENT_ID="$(az ad app list --display-name "$APP_REGISTRATION_NAME" --query "[0].appId" -o tsv 2>/dev/null || echo '')"
  if [ -z "$CLIENT_ID" ]; then
    CLIENT_ID="$(az ad app create --display-name "$APP_REGISTRATION_NAME" --query appId -o tsv 2>/dev/null || echo '')"
    if [ -z "$CLIENT_ID" ]; then
      warn "Could not register an Entra application."
      warn "Your tenant may restrict app registration, or you lack the permission."
      OIDC_READY=false
      return 0
    fi
    ok "Created app registration ${APP_REGISTRATION_NAME}"
  else
    ok "Reusing app registration ${APP_REGISTRATION_NAME}"
  fi

# Graph is eventually consistent after app creation — retry rather than die.
if ! az ad sp show --id "$CLIENT_ID" >/dev/null 2>&1; then
  retry 12 5 az ad sp create --id "$CLIENT_ID" >/dev/null \
    || { warn "Could not create the service principal (Entra replication)."; OIDC_READY=false; return 0; }
fi
SP_OBJECT_ID="$(retry 12 5 az ad sp show --id "$CLIENT_ID" --query id -o tsv)"
ok "Service principal ready"

# One federated credential. The deploy job declares `environment: demo`, and a job
# that references an environment ALWAYS presents an environment-scoped subject —
# for tag pushes and workflow_dispatch alike. A ref-scoped credential would never
# match, so adding one would be dead configuration that silently widens trust.
FED_NAME="github-env-demo"
FED_SUBJECT="repo:${GITHUB_REPO}:environment:${ENVIRONMENT}"
if az ad app federated-credential list --id "$CLIENT_ID" --query "[?name=='${FED_NAME}']" -o tsv 2>/dev/null | grep -q .; then
  ok "Federated credential '${FED_NAME}' already present"
else
  retry 12 5 az ad app federated-credential create --id "$CLIENT_ID" --parameters "{
    \"name\": \"${FED_NAME}\",
    \"issuer\": \"https://token.actions.githubusercontent.com\",
    \"subject\": \"${FED_SUBJECT}\",
    \"audiences\": [\"api://AzureADTokenExchange\"]
  }" >/dev/null || { warn "Could not create the federated credential."; OIDC_READY=false; return 0; }
  ok "Added federated credential '${FED_NAME}' (${FED_SUBJECT})"
fi

# Contributor on the resource group only — never the whole subscription.
# Failures here are NOT swallowed: a silent failure would surface much later as an
# opaque AuthorizationFailed in the first CD run.
say "Granting the deploy identity Contributor on ${RESOURCE_GROUP}"
RG_SCOPE="/subscriptions/${SUBSCRIPTION_ID}/resourceGroups/${RESOURCE_GROUP}"
if az role assignment list --assignee "$SP_OBJECT_ID" --scope "$RG_SCOPE" --query "[?roleDefinitionName=='Contributor']" -o tsv 2>/dev/null | grep -q .; then
  ok "Role assignment already present"
else
  if ! retry 10 15 az role assignment create \
        --assignee-object-id "$SP_OBJECT_ID" \
        --assignee-principal-type ServicePrincipal \
        --role Contributor \
        --scope "$RG_SCOPE" >/dev/null 2>&1; then
    warn "Could not create the role assignment."
    warn "This needs Owner or User Access Administrator on the subscription;"
    warn "plain Contributor cannot create role assignments."
    warn ""
    warn "The app is deployed and working — only GitHub's automatic deploys are"
    warn "blocked. Ask an admin to run:"
    warn "  az role assignment create --assignee-object-id ${SP_OBJECT_ID} \\"
    warn "    --assignee-principal-type ServicePrincipal --role Contributor \\"
    warn "    --scope ${RG_SCOPE}"
    OIDC_READY=false
  else
    ok "Role assigned (scoped to the resource group)"
  fi
fi
}

if [ "${SKIP_OIDC:-0}" = "1" ]; then
  warn "SKIP_OIDC=1 — skipping the GitHub OIDC setup"
  OIDC_READY=false
else
  setup_oidc || true
fi

# ── 6. Configure the GitHub repo ─────────────────────────────────────────────
say "Setting GitHub Actions variables"
if [ "$OIDC_READY" != "true" ]; then
  warn "Skipping — the OIDC identity is not usable yet (see above)."
  warn "The deployed app is unaffected; only 'git tag' auto-deploys need this."
elif command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  gh api "repos/${GITHUB_REPO}/environments/${ENVIRONMENT}" -X PUT >/dev/null 2>&1 \
    && ok "Environment '${ENVIRONMENT}' ready" \
    || warn "Could not create the '${ENVIRONMENT}' environment — create it in Settings → Environments"
  for kv in \
      "AZURE_CLIENT_ID=${CLIENT_ID}" \
      "AZURE_TENANT_ID=${TENANT_ID}" \
      "AZURE_SUBSCRIPTION_ID=${SUBSCRIPTION_ID}" \
      "AZURE_RESOURCE_GROUP=${RESOURCE_GROUP}" \
      "AZURE_REGISTRY_NAME=${REGISTRY_NAME}" \
      "AZURE_CONTAINER_APP=${CONTAINER_APP}"; do
    gh variable set "${kv%%=*}" --repo "$GITHUB_REPO" --body "${kv#*=}" >/dev/null
  done
  ok "Variables set on ${GITHUB_REPO}"
else
  cat <<EOF

  gh CLI not available. Add these in GitHub →
    Settings → Secrets and variables → Actions → Variables

    AZURE_CLIENT_ID        ${CLIENT_ID}
    AZURE_TENANT_ID        ${TENANT_ID}
    AZURE_SUBSCRIPTION_ID  ${SUBSCRIPTION_ID}
    AZURE_RESOURCE_GROUP   ${RESOURCE_GROUP}
    AZURE_REGISTRY_NAME    ${REGISTRY_NAME}
    AZURE_CONTAINER_APP    ${CONTAINER_APP}

  Also create an Environment named '${ENVIRONMENT}'
    (Settings → Environments → New environment).
EOF
fi

# ── 7. Verify ────────────────────────────────────────────────────────────────
say "Verifying the deployment"
HEALTH=""
for _ in $(seq 1 24); do
  HEALTH="$(curl -fsS --max-time 10 "${APP_URL}/healthz" 2>/dev/null || echo '')"
  [ -n "$HEALTH" ] && break
  sleep 5
done
if [ -n "$HEALTH" ]; then
  ok "App is live: ${HEALTH}"
else
  warn "App did not answer /healthz yet — it may still be starting. Check:"
  warn "  az containerapp logs show -n ${CONTAINER_APP} -g ${RESOURCE_GROUP} --follow"
fi

# ── 8. Done ──────────────────────────────────────────────────────────────────
say "Bootstrap complete"
cat <<EOF
  Resource group : ${RESOURCE_GROUP}  (${LOCATION})
  App URL        : ${APP_URL}
  Web UI         : ${APP_URL}  (React console)

  Deploy future changes by tagging:

      git tag v1.0.0 && git push origin v1.0.0

  ┌─ SAVE THIS — the Postgres admin password is not recoverable ──────────────┐
     ${POSTGRES_ADMIN_PASSWORD}
  └───────────────────────────────────────────────────────────────────────────┘

  Tear the whole estate down with:

      az group delete --name ${RESOURCE_GROUP} --yes --no-wait
EOF
