// A single demo application running on the shared Container Apps environment.
// Reusable: demo projects #2 and #3 instantiate this same module with a different
// appName / image / targetPort.
//
// Minimal config: 0.25 vCPU / 0.5 GiB, scale 0→1. Scale-to-zero means an idle demo
// app costs nothing; the first request after idle pays a few seconds of cold start,
// which is the right trade for a showcase estate.
//
// Multi-revision mode is enabled so the platform can do traffic-split/canary
// promotions later (POC-PLAN §5) without recreating the app — that setting cannot
// be changed later without disruption, so it is set correctly up front.

param appName string
param namePrefix string
param environmentName string
param location string
param tags object
param containerAppsEnvironmentId string
param registryLoginServer string
param registryName string

@description('Full image reference incl. tag. Empty on the first infra-only deploy, before any image has been pushed.')
param image string

param targetPort int

@secure()
param databaseUrl string

@secure()
param jwtSecret string

// Before the first image exists, run Microsoft's hello-world image so the app
// provisions successfully. bootstrap.sh performs a second deployment with the real
// image immediately after building it, so the placeholder is only ever transient.
//
// `usingPlaceholder` now gates ONLY the health probes — the placeholder does not
// serve /healthz or /readyz, so probing it would keep the revision permanently
// unhealthy. Registry credentials are NOT gated on it (see `registries` below).
var placeholderImage = 'mcr.microsoft.com/k8se/quickstart:latest'
var effectiveImage = empty(image) ? placeholderImage : image
var usingPlaceholder = empty(image)

resource registry 'Microsoft.ContainerRegistry/registries@2023-11-01-preview' existing = {
  name: registryName
}

resource app 'Microsoft.App/containerApps@2024-03-01' = {
  name: 'ca-${namePrefix}-${appName}-${environmentName}'
  location: location
  tags: tags
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    managedEnvironmentId: containerAppsEnvironmentId
    configuration: {
      activeRevisionsMode: 'Multiple'
      ingress: {
        external: true
        targetPort: targetPort
        transport: 'auto'
        allowInsecure: false
        traffic: [
          {
            latestRevision: true
            weight: 100
          }
        ]
      }
      // Registry credentials are configured UNCONDITIONALLY — including while the
      // public placeholder image is running.
      //
      // This is load-bearing: the CD pipeline deploys with `az containerapp update
      // --image`, which has NO registry arguments and does not attach ACR
      // credentials. If registry config were only emitted once a real image was
      // set, the app would be created with `registries: []` and every subsequent
      // pull from the private ACR would fail with 401 UNAUTHORIZED — the ARM PUT
      // still succeeds, so the failure would surface only as an unhealthy revision.
      //
      // Listing an ACR here is harmless while the placeholder runs: Container Apps
      // only applies these credentials to images whose host matches `server`, and
      // the placeholder is pulled anonymously from mcr.microsoft.com.
      registries: [
        {
          server: registryLoginServer
          username: registry.listCredentials().username
          passwordSecretRef: 'registry-password'
        }
      ]
      secrets: [
        {
          name: 'registry-password'
          value: registry.listCredentials().passwords[0].value
        }
        {
          name: 'database-url'
          value: databaseUrl
        }
        {
          name: 'jwt-secret'
          value: jwtSecret
        }
      ]
    }
    template: {
      containers: [
        {
          name: appName
          image: effectiveImage
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          env: [
            { name: 'NODE_ENV', value: 'production' }
            { name: 'PORT', value: string(targetPort) }
            { name: 'LOG_LEVEL', value: 'info' }
            { name: 'DATABASE_URL', secretRef: 'database-url' }
            { name: 'JWT_SECRET', secretRef: 'jwt-secret' }
          ]
          // Probes are omitted while the placeholder image is running, since it
          // does not serve /healthz or /readyz.
          probes: usingPlaceholder ? [] : [
            {
              type: 'Liveness'
              httpGet: {
                path: '/healthz'
                port: targetPort
              }
              initialDelaySeconds: 5
              periodSeconds: 30
              failureThreshold: 3
            }
            {
              type: 'Readiness'
              httpGet: {
                path: '/readyz'
                port: targetPort
              }
              initialDelaySeconds: 5
              periodSeconds: 15
              failureThreshold: 3
            }
          ]
        }
      ]
      scale: {
        minReplicas: 0
        maxReplicas: 1
      }
    }
  }
}

output name string = app.name
output url string = 'https://${app.properties.configuration.ingress.fqdn}'
output fqdn string = app.properties.configuration.ingress.fqdn
output principalId string = app.identity.principalId
