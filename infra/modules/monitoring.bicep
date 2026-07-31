// Log Analytics workspace — required by the Container Apps environment for logs.
// Minimal config: pay-as-you-go with a 30-day retention and a small daily cap so
// a runaway log loop cannot produce a surprise bill on a demo estate.

param namePrefix string
param environmentName string
param location string
param tags object

resource workspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'log-${namePrefix}-${environmentName}'
  location: location
  tags: tags
  properties: {
    sku: {
      name: 'PerGB2018'
    }
    retentionInDays: 30
    workspaceCapping: {
      dailyQuotaGb: 1
    }
    publicNetworkAccessForIngestion: 'Enabled'
    publicNetworkAccessForQuery: 'Enabled'
  }
}

// NOTE: the workspace shared key is deliberately NOT emitted as a module output.
// Deployment outputs are persisted in the resource group's deployment history and
// readable by anyone with Reader on the RG. The Container Apps environment module
// reads the key itself via an `existing` reference instead.
output id string = workspace.id
output name string = workspace.name
output customerId string = workspace.properties.customerId
