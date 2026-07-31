// ─────────────────────────────────────────────────────────────────────────────
// Ba0Ba0 demo estate — main template (subscription-scoped)
//
// Creates ONE resource group holding the shared platform, plus this project's
// container app. Projects #2 and #3 add their own containerApp module block
// (see the "PER-PROJECT APPS" section) and redeploy this same file — the shared
// resources are idempotent, so nothing is torn down.
//
// Region: Southeast Asia (physically Singapore) — the closest region to Singapore.
//
// Deploy:
//   az deployment sub create \
//     --name baobao-demo \
//     --location southeastasia \
//     --template-file infra/main.bicep \
//     --parameters infra/main.parameters.json
// ─────────────────────────────────────────────────────────────────────────────

targetScope = 'subscription'

@description('Short name for the estate; used to derive resource names.')
param namePrefix string = 'baobao'

@description('Deployment environment tag (demo estate uses a single env).')
@allowed(['demo', 'test', 'prod'])
param environmentName string = 'demo'

@description('Azure region. southeastasia = Singapore, the closest region.')
param location string = 'southeastasia'

@description('PostgreSQL administrator login.')
param postgresAdminUser string = 'baobao'

@description('PostgreSQL administrator password. Pass at deploy time; never commit.')
@secure()
param postgresAdminPassword string

@description('Container image for the payments API (incl. tag). Empty on the very first infra deploy, before any image exists — a public placeholder is used instead.')
param paymentsApiImage string = ''

@description('JWT signing secret for the payments API. Pass at deploy time; never commit.')
@secure()
param paymentsApiJwtSecret string

@description('Operator public IP allowed through the Postgres firewall for the one-time seed. Empty = no client rule.')
param operatorIpAddress string = ''

var tags = {
  project: 'baobao-demo'
  environment: environmentName
  managedBy: 'bicep'
  costCentre: 'poc'
}

@description('Resource group to create. Shared by all the iCompaz demo projects.')
param resourceGroupName string = 'icompaz-patch'

// ── Resource group ───────────────────────────────────────────────────────────
resource rg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: resourceGroupName
  location: location
  tags: tags
}

// ── Shared platform (one per estate; all demo projects share these) ──────────
module monitoring 'modules/monitoring.bicep' = {
  name: 'monitoring'
  scope: rg
  params: {
    namePrefix: namePrefix
    environmentName: environmentName
    location: location
    tags: tags
  }
}

module registry 'modules/registry.bicep' = {
  name: 'registry'
  scope: rg
  params: {
    namePrefix: namePrefix
    environmentName: environmentName
    location: location
    tags: tags
  }
}

module postgres 'modules/postgres.bicep' = {
  name: 'postgres'
  scope: rg
  params: {
    namePrefix: namePrefix
    environmentName: environmentName
    location: location
    tags: tags
    adminUser: postgresAdminUser
    adminPassword: postgresAdminPassword
    operatorIpAddress: operatorIpAddress
    // One server, one database per demo project. Add project #2/#3 databases here.
    databaseNames: [
      'payments'
    ]
  }
}

module containerAppsEnv 'modules/container-apps-env.bicep' = {
  name: 'container-apps-env'
  scope: rg
  params: {
    namePrefix: namePrefix
    environmentName: environmentName
    location: location
    tags: tags
    logAnalyticsWorkspaceName: monitoring.outputs.name
  }
}

// ── PER-PROJECT APPS ─────────────────────────────────────────────────────────
// Project #1 — payments API (this repo). Serves the JSON API and the React UI
// from a single container. Copy this block for demo projects #2 and #3.
module paymentsApi 'modules/container-app.bicep' = {
  name: 'app-payments-api'
  scope: rg
  params: {
    appName: 'payments-api'
    namePrefix: namePrefix
    environmentName: environmentName
    location: location
    tags: tags
    containerAppsEnvironmentId: containerAppsEnv.outputs.environmentId
    registryLoginServer: registry.outputs.loginServer
    registryName: registry.outputs.name
    image: paymentsApiImage
    targetPort: 3000
    // sslmode=verify-full: Azure PostgreSQL requires TLS. `verify-full` is used
    // rather than `require` because node-postgres currently treats `require` as an
    // alias for `verify-full` but has announced it will switch to weaker libpq
    // semantics in a future major — being explicit keeps behaviour stable across
    // that change. Azure's server certificate chains to a publicly-trusted root
    // that Node already bundles, so verification succeeds without shipping a CA.
    databaseUrl: 'postgresql://${postgresAdminUser}:${uriComponent(postgresAdminPassword)}@${postgres.outputs.fqdn}:5432/payments?sslmode=verify-full'
    jwtSecret: paymentsApiJwtSecret
  }
}

// ── Outputs (consumed by the CD workflow) ────────────────────────────────────
output resourceGroupName string = rg.name
output registryName string = registry.outputs.name
output registryLoginServer string = registry.outputs.loginServer
output postgresFqdn string = postgres.outputs.fqdn
output paymentsApiName string = paymentsApi.outputs.name
output paymentsApiUrl string = paymentsApi.outputs.url
