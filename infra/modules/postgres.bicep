// PostgreSQL Flexible Server — shared by every demo project (one database each).
//
// Minimal config: Burstable B1ms (1 vCore, 2 GiB) with 32 GiB storage, no HA, no
// read replicas, 7-day backups. This is the smallest supported tier and the
// single biggest line item on the estate (~$13/mo).
//
// Network: public access with an Azure-services firewall rule, which is what lets
// Container Apps reach it without a VNet. A production estate would use private
// networking; called out in DEPLOYMENT.md as a deliberate demo-scope choice.

param namePrefix string
param environmentName string
param location string
param tags object
param adminUser string

@secure()
param adminPassword string

@description('Databases to create on the server — one per demo project.')
param databaseNames array

@description('Operator public IP allowed to connect (for the one-time seed). Empty = no client rule.')
param operatorIpAddress string = ''

var serverName = toLower('psql-${namePrefix}-${environmentName}-${uniqueString(resourceGroup().id)}')

resource server 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: serverName
  location: location
  tags: tags
  sku: {
    name: 'Standard_B1ms'
    tier: 'Burstable'
  }
  properties: {
    version: '16'
    administratorLogin: adminUser
    administratorLoginPassword: adminPassword
    storage: {
      storageSizeGB: 32
      autoGrow: 'Disabled'
    }
    backup: {
      backupRetentionDays: 7
      geoRedundantBackup: 'Disabled'
    }
    highAvailability: {
      mode: 'Disabled'
    }
    network: {
      publicNetworkAccess: 'Enabled'
    }
  }
}

// Allow other Azure services (Container Apps) to reach the server.
// 0.0.0.0 is the documented sentinel for "Azure services", NOT the public internet.
resource allowAzureServices 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2024-08-01' = {
  parent: server
  name: 'AllowAllAzureServices'
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'
  }
}

// Azure PostgreSQL blocks CREATE EXTENSION unless the extension is on the server's
// allow-list, so db/schema.sql's `CREATE EXTENSION IF NOT EXISTS "pgcrypto"` fails
// with 'extension "pgcrypto" is not allow-listed for users in Azure Database for
// PostgreSQL'. Allow-listing it here keeps the application's schema unchanged —
// the infrastructure adapts to the app, not the other way round.
resource extensionsAllowList 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: server
  name: 'azure.extensions'
  properties: {
    value: 'PGCRYPTO'
    source: 'user-override'
  }
}

// Allows the operator's workstation to run the one-time `npm run seed`. Without
// this the Azure PG gateway rejects the connection before authentication, and the
// database is never seeded — a failure invisible to CI, because /healthz has no DB
// dependency and `SELECT 1` succeeds against an empty database, so the deploy goes
// green while every /api route 500s on a missing relation.
// Remove it after seeding if you want the server closed to the internet again.
resource allowOperator 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2024-08-01' = if (!empty(operatorIpAddress)) {
  parent: server
  name: 'AllowOperatorWorkstation'
  properties: {
    startIpAddress: operatorIpAddress
    endIpAddress: operatorIpAddress
  }
  // Azure serialises writes to a flexible server; overlapping child writes return
  // 409 "an ongoing operation is in progress". Chaining the children avoids it.
  dependsOn: [
    allowAzureServices
    extensionsAllowList
  ]
}

resource databases 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = [
  for dbName in databaseNames: {
    parent: server
    name: dbName
    properties: {
      charset: 'UTF8'
      collation: 'en_US.utf8'
    }
    // Serialise after the firewall rules for the same 409 reason above.
    dependsOn: [
      allowAzureServices
      allowOperator
      extensionsAllowList
    ]
  }
]

output name string = server.name
output fqdn string = server.properties.fullyQualifiedDomainName
output id string = server.id
