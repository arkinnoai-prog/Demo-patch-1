// Azure Container Registry — holds the images for every demo project.
// Basic SKU (~$5/mo) is ample: a handful of small images, no geo-replication.
//
// adminUserEnabled is true so the Container App can pull with a registry
// username/password without extra role plumbing. For a production estate you
// would disable this and use a managed identity with the AcrPull role instead —
// noted in DEPLOYMENT.md as a deliberate demo-scope simplification.

param namePrefix string
param environmentName string
param location string
param tags object

// Registry names are globally unique and alphanumeric-only.
var registryName = toLower('cr${namePrefix}${environmentName}${uniqueString(resourceGroup().id)}')

resource registry 'Microsoft.ContainerRegistry/registries@2023-11-01-preview' = {
  name: registryName
  location: location
  tags: tags
  sku: {
    name: 'Basic'
  }
  properties: {
    adminUserEnabled: true
    publicNetworkAccess: 'Enabled'
    anonymousPullEnabled: false
  }
}

output name string = registry.name
output loginServer string = registry.properties.loginServer
output id string = registry.id
