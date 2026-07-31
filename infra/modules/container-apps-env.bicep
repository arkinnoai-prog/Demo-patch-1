// Container Apps managed environment — the shared runtime all demo projects sit in.
// Consumption workload profile only: you pay per request/second of actual use, and
// apps configured to scale to zero cost nothing while idle.

param namePrefix string
param environmentName string
param location string
param tags object

@description('Name of the Log Analytics workspace. The shared key is read here rather than passed in, so it never becomes a deployment output.')
param logAnalyticsWorkspaceName string

resource workspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' existing = {
  name: logAnalyticsWorkspaceName
}

resource env 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: 'cae-${namePrefix}-${environmentName}'
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: workspace.properties.customerId
        sharedKey: workspace.listKeys().primarySharedKey
      }
    }
    zoneRedundant: false
  }
}

output environmentId string = env.id
output name string = env.name
output defaultDomain string = env.properties.defaultDomain
