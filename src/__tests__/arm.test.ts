import { describe, expect, it } from 'vitest';
import { exits, found, read, stops, ways } from './plan';

const template = (resources: unknown, more: object = {}) =>
  read(
    JSON.stringify(
      {
        $schema:
          'https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#',
        contentVersion: '1.0.0.0',
        ...more,
        resources,
      },
      null,
      2
    )
  );
const resource = (type: string, name: string, properties: object = {}) => ({
  type: `Microsoft.${type}`,
  apiVersion: '2025-01-01',
  name,
  properties,
});

describe('Azure ARM', () => {
  it('works out names, variables and references', () => {
    const plan = template(
      [
        resource('Sql/servers', "[variables('sql')]"),
        resource('Cache/redis', "[format('{0}-cache', parameters('prefix'))]"),
        resource('Storage/storageAccounts', 'files'),
        resource('Web/sites', "[concat(parameters('prefix'), '-web')]", {
          siteConfig: {
            appSettings: [
              {
                name: 'SQL',
                value:
                  "[concat('Server=tcp:', variables('sql'), '.database.windows.net,1433')]",
              },
              {
                name: 'CACHE',
                value:
                  "[listKeys(resourceId('Microsoft.Cache/redis', format('{0}-cache', parameters('prefix'))), '2024-11-01').primaryKey]",
              },
              {
                name: 'FILES',
                value: "[reference('files').primaryEndpoints.blob]",
              },
            ],
          },
        }),
      ],
      {
        parameters: { prefix: { type: 'string', defaultValue: 'shop' } },
        variables: {
          sql: "[concat('sql-', uniqueString(resourceGroup().id))]",
        },
      }
    );
    expect(ways(plan)).toEqual([
      'shop-web → files',
      'shop-web → shop-cache',
      'shop-web → sql',
    ]);
    expect(exits(plan)).toEqual({ 'shop-web': ['443'] });
  });

  it('finds the subnet of a server and its open doors', () => {
    const plan = template([
      resource('Network/virtualNetworks', 'office', {
        subnets: [
          {
            name: 'servers',
            properties: {
              networkSecurityGroup: {
                id: "[resourceId('Microsoft.Network/networkSecurityGroups', 'guard')]",
              },
            },
          },
        ],
      }),
      resource('Network/networkSecurityGroups', 'guard', {
        securityRules: [
          {
            name: 'rdp',
            properties: {
              access: 'Allow',
              direction: 'Inbound',
              protocol: 'Tcp',
              sourceAddressPrefix: '*',
              destinationPortRange: '3389',
            },
          },
        ],
      }),
      resource('Network/networkInterfaces', 'nic', {
        ipConfigurations: [
          {
            properties: {
              publicIPAddress: {
                id: "[resourceId('Microsoft.Network/publicIPAddresses', 'ip')]",
              },
              subnet: {
                id: "[resourceId('Microsoft.Network/virtualNetworks/subnets', 'office', 'servers')]",
              },
            },
          },
        ],
      }),
      resource('Network/publicIPAddresses', 'ip'),
      resource('Compute/virtualMachines', 'vm', {
        hardwareProfile: { vmSize: 'Standard_B2s' },
        networkProfile: {
          networkInterfaces: [
            {
              id: "[resourceId('Microsoft.Network/networkInterfaces', 'nic')]",
            },
          ],
        },
      }),
    ]);
    expect(stops(plan)).toEqual(['vm: office']);
    expect(plan.stations[0].detail).toBe('VM b2s');
    expect(exits(plan)).toEqual({ vm: ['3389'] });
    expect(found(plan)).toEqual(['open-admin']);
  });

  it('follows nested deployments, as Bicep writes them', () => {
    const plan = template({
      data: {
        ...resource('Resources/deployments', 'data', {
          parameters: { name: { value: 'orders' } },
          template: {
            parameters: { name: { type: 'string' } },
            resources: [resource('Sql/servers', "[parameters('name')]")],
            outputs: {
              host: {
                value:
                  "[reference(resourceId('Microsoft.Sql/servers', parameters('name'))).fullyQualifiedDomainName]",
              },
            },
          },
        }),
      },
      web: resource('Web/sites', 'web', {
        siteConfig: {
          appSettings: [
            { name: 'DB', value: "[reference('data').outputs.host.value]" },
          ],
        },
      }),
    });
    expect(ways(plan)).toEqual(['web → orders']);
  });

  it('warns when a database lets everybody in', () => {
    const rule = (start: string, end: string) =>
      template([
        resource('Sql/servers', 'db'),
        resource('Sql/servers/firewallRules', 'db/rule', {
          startIpAddress: start,
          endIpAddress: end,
        }),
      ]);
    expect(found(rule('0.0.0.0', '255.255.255.255'))).toEqual(['open-store']);
    // This special rule only lets Azure itself in.
    expect(found(rule('0.0.0.0', '0.0.0.0'))).toEqual([]);
  });
});
