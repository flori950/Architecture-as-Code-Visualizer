import { isPlainSecret } from '../hosts';
import type { Path, Source } from '../source';
import type { Plan } from '../types';
import { snake } from './cloudformation';
import { networkOf, type Resource, type Secret } from './network';
import {
  isDict,
  listOf,
  mentions,
  Mixed,
  Ref,
  textOf,
  type Dict,
  type Value,
} from './values';

const TYPES: Record<string, string> = {
  'compute/virtualmachines': 'azurerm_linux_virtual_machine',
  'compute/virtualmachinescalesets': 'azurerm_linux_virtual_machine_scale_set',
  'web/sites': 'azurerm_linux_web_app',
  'web/staticsites': 'azurerm_static_web_app',
  'app/containerapps': 'azurerm_container_app',
  'app/managedenvironments': 'azurerm_container_app_environment',
  'containerinstance/containergroups': 'azurerm_container_group',
  'containerservice/managedclusters': 'azurerm_kubernetes_cluster',
  'cognitiveservices/accounts': 'azurerm_cognitive_account',
  'logic/workflows': 'azurerm_logic_app_workflow',
  'network/applicationgateways': 'azurerm_application_gateway',
  'network/loadbalancers': 'azurerm_lb',
  'network/frontdoors': 'azurerm_cdn_frontdoor_profile',
  'cdn/profiles': 'azurerm_cdn_frontdoor_profile',
  'apimanagement/service': 'azurerm_api_management',
  'sql/servers': 'azurerm_mssql_server',
  'dbforpostgresql/flexibleservers': 'azurerm_postgresql_flexible_server',
  'dbforpostgresql/servers': 'azurerm_postgresql_flexible_server',
  'dbformysql/flexibleservers': 'azurerm_mysql_flexible_server',
  'dbformysql/servers': 'azurerm_mysql_flexible_server',
  'documentdb/databaseaccounts': 'azurerm_cosmosdb_account',
  'search/searchservices': 'azurerm_search_service',
  'cache/redis': 'azurerm_redis_cache',
  'cache/redisenterprise': 'azurerm_redis_cache',
  'storage/storageaccounts': 'azurerm_storage_account',
  'servicebus/namespaces': 'azurerm_servicebus_namespace',
  'eventhub/namespaces': 'azurerm_eventhub_namespace',
  'eventgrid/topics': 'azurerm_eventgrid_topic',
  'signalrservice/signalr': 'azurerm_signalr_service',
  'network/virtualnetworks': 'azurerm_virtual_network',
  'network/virtualnetworks/subnets': 'azurerm_subnet',
  'network/virtualnetworks/virtualnetworkpeerings':
    'azurerm_virtual_network_peering',
  'network/networksecuritygroups': 'azurerm_network_security_group',
  'network/networksecuritygroups/securityrules':
    'azurerm_network_security_rule',
  'network/networkinterfaces': 'azurerm_network_interface',
  'network/privateendpoints': 'azurerm_private_endpoint',
};
const QUIET =
  /^(authorization|insights|operationalinsights|managedidentity|keyvault|resources|containerregistry|alertsmanagement|portal|policyinsights|recoveryservices|automation|web\/(serverfarms|certificates|connections)|network\/(publicipaddresses|publicipprefixes|privatednszones|dnszones|routetables|natgateways|bastionhosts|networkwatchers|applicationsecuritygroups|privateendpoints|frontdoorwebapplicationfirewallpolicies|applicationgatewaywebapplicationfirewallpolicies)|compute\/(disks|availabilitysets|images|sshpublickeys|galleries|proximityplacementgroups)|storage\/.*)(\/|$)/;

/** Names that only the deployment knows. The rest of the name stays useful. */
const LATER = '…';
/** `shop.database.windows.net` names a server without pointing at it. */
const HOST =
  /([\w…-]+)\.(?:database|postgres\.database|mysql\.database|redis\.cache|blob\.core|queue\.core|table\.core|file\.core|servicebus|documents|search|privatelink|azurewebsites|scm)\.[\w.]*(?:net|com)/g;

type Raw = Record<string, unknown>;
const raw = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Raw)
    : {};

interface Scope {
  parameters: Map<string, Value>;
  template: Raw;
  /** Variables being worked out right now, so that none waits for itself. */
  open: Set<string>;
}

interface Entry {
  id: string;
  /** Without the leading `Microsoft.`, in lower case. */
  type: string;
  name: string;
  symbol: string;
  raw: Raw;
  scope: Scope;
  path: Path;
  parent?: string;
}

const idOf = (type: string, name: string) =>
  `${type.toLowerCase().replace(/^microsoft\./, '')}:${name.toLowerCase()}`;

export const readArm = ({ value, at }: Source): Plan => {
  const entries: Entry[] = [];
  const outputs = new Map<string, Scope>();
  const find = (id: string) => entries.find(entry => entry.id === id);

  // ---- Expressions such as `[concat('shop-', parameters('stage'))]`
  const evaluate = (text: string, scope: Scope): Value => {
    let pos = 0;
    const space = () => {
      while (/\s/.test(text[pos] ?? '')) pos += 1;
    };
    const expression = (): Value => {
      space();
      if (text[pos] === "'") {
        let result = '';
        for (pos += 1; pos < text.length; pos += 1) {
          if (text[pos] !== "'") result += text[pos];
          else if (text[pos + 1] === "'") {
            result += "'";
            pos += 1;
          } else break;
        }
        pos += 1;
        return result;
      }
      const number = /^-?\d+/.exec(text.slice(pos))?.[0];
      if (number) {
        pos += number.length;
        return Number(number);
      }
      const name = /^[\w.]+/.exec(text.slice(pos))?.[0] ?? '';
      if (!name) {
        pos = text.length;
        return null;
      }
      pos += name.length;
      space();
      const args: Value[] = [];
      if (text[pos] === '(') {
        pos += 1;
        for (space(); pos < text.length && text[pos] !== ')'; space()) {
          args.push(expression());
          space();
          if (text[pos] === ',') pos += 1;
        }
        pos += 1;
      }
      let result = call(name.toLowerCase(), args, scope);
      for (;;) {
        if (text[pos] === '.') {
          const key = /^\w+/.exec(text.slice(pos + 1))?.[0] ?? '';
          pos += key.length + 1;
          result = step(result, key);
        } else if (text[pos] === '[') {
          pos += 1;
          const key = expression();
          space();
          pos += 1;
          result =
            Array.isArray(result) && typeof key === 'number'
              ? (result[key] ?? null)
              : step(result, textOf(key));
        } else return result;
      }
    };
    return expression();
  };

  const step = (value: Value, key: string): Value => {
    if (value === ENVIRONMENT)
      return /sql/i.test(key)
        ? '.database.windows.net'
        : /storage/i.test(key)
          ? 'core.windows.net'
          : ENVIRONMENT;
    if (value instanceof Ref) {
      const inner = outputs.get(value.to);
      if (inner && value.path.at(-1) === 'outputs') {
        const output = raw(raw(inner.template.outputs)[key]);
        return new Mixed([convert(output.value, inner)]);
      }
      return new Ref(value.to, [...value.path, key]);
    }
    if (value instanceof Mixed)
      return value.parts.length === 1 ? value.parts[0] : value;
    if (isDict(value)) {
      const found = Object.keys(value).find(
        name => name === key || name === snake(key)
      );
      return found ? value[found] : null;
    }
    return value === LATER ? LATER : null;
  };
  const ENVIRONMENT = '@environment';

  const target = (text: string): Ref | null => {
    const [space, kind, ...rest] = text
      .replace(/^.*\/providers\//, '')
      .split('/');
    if (!kind) {
      const found = entries.find(
        e => e.symbol === text || e.name.toLowerCase() === text.toLowerCase()
      );
      return found ? new Ref(found.id) : null;
    }
    // `Microsoft.Sql/servers/shop/databases/orders`: names and types alternate.
    const names = rest.filter((_, i) => i % 2 === 0);
    const kinds = rest.filter((_, i) => i % 2 === 1);
    return resource([`${space}/${[kind, ...kinds].join('/')}`, ...names]);
  };
  const resource = (parts: string[]): Ref | null => {
    const start = parts.findIndex(part => /^[\w.]+\/\w/.test(part));
    if (start < 0) return null;
    let kinds = parts[start].split('/');
    let names = parts.slice(start + 1).flatMap(name => name.split('/'));
    // A part without an entry of its own counts as its parent.
    while (names.length) {
      const found = find(idOf(kinds.join('/'), names.join('/')));
      if (found) return new Ref(found.id);
      kinds = kinds.slice(0, -1);
      names = names.slice(0, -1);
    }
    return null;
  };

  const call = (name: string, args: Value[], scope: Scope): Value => {
    const [first = null] = args;
    const refOf = (item: Value): Value =>
      typeof item === 'string' ? target(item) : item;
    switch (name) {
      case 'parameters':
        return scope.parameters.get(textOf(first).toLowerCase()) ?? LATER;
      case 'variables': {
        const key = textOf(first);
        const variables = raw(scope.template.variables);
        const own = Object.keys(variables).find(
          v => v.toLowerCase() === key.toLowerCase()
        );
        if (!own || scope.open.has(own)) return null;
        scope.open.add(own);
        const result = convert(variables[own], scope);
        scope.open.delete(own);
        return result;
      }
      case 'concat':
        return args.some(Array.isArray) ? args.flatMap(listOf) : joined(args);
      case 'format':
        return joined(
          textOf(first)
            .split(/(\{\d+\})/)
            .filter(Boolean)
            .map(piece =>
              /^\{\d+\}$/.test(piece)
                ? (args[Number(piece.slice(1, -1)) + 1] ?? LATER)
                : piece
            )
        );
      case 'tolower':
        return textOf(first).toLowerCase() || first;
      case 'toupper':
        return textOf(first).toUpperCase() || first;
      case 'string':
      case 'json':
      case 'trim':
      case 'take':
      case 'substring':
      case 'base64':
        return first;
      case 'replace':
        return textOf(first)
          ? textOf(first).replaceAll(textOf(args[1]) || LATER, textOf(args[2]))
          : first;
      case 'resourceid':
      case 'subscriptionresourceid':
      case 'tenantresourceid':
      case 'extensionresourceid':
        return resource(args.map(textOf)) ?? LATER;
      case 'reference':
        return refOf(first) ?? LATER;
      case 'if':
        return args[1] ?? args[2] ?? null;
      case 'coalesce':
        return args.find(arg => arg !== null && arg !== LATER) ?? null;
      case 'createarray':
        return args;
      case 'range':
        return Array.from(
          { length: Math.min(Number(textOf(args[1])) || 0, 100) },
          (_, i) => Number(textOf(first)) + i
        );
      case 'length':
        return Array.isArray(first) ? first.length : textOf(first).length;
      case 'union':
        return args.some(Array.isArray)
          ? args.flatMap(listOf)
          : (Object.assign({}, ...args.filter(isDict)) as Dict);
      case 'createobject': {
        const dict: Dict = {};
        for (let i = 0; i + 1 < args.length; i += 2)
          dict[textOf(args[i])] = args[i + 1];
        return dict;
      }
      case 'environment':
        return ENVIRONMENT;
      case 'true':
        return true;
      case 'false':
        return false;
      default: {
        // `listKeys(resourceId(…), …)` and its many relatives
        const refs = args.map(refOf).flatMap(arg => mentions(arg));
        if (/^list/.test(name) && refs.length) return refs[0].ref;
        return refs.length ? new Mixed(refs.map(m => m.ref)) : LATER;
      }
    }
  };
  const joined = (parts: Value[]): Value => {
    const known = parts.map(part => part ?? LATER);
    return known.some(part => mentions(part).length)
      ? new Mixed(known)
      : known.map(part => textOf(part) || LATER).join('');
  };

  const text = (item: string, scope: Scope): Value => {
    if (!/^\[(?!\[)[\s\S]*\]$/.test(item)) return item;
    return evaluate(item.slice(1, -1), scope);
  };
  const convert = (item: unknown, scope: Scope): Value => {
    if (typeof item === 'string') {
      const result = text(item, scope);
      const plain = result instanceof Mixed ? result.parts : [result];
      const hosts = plain
        .filter(part => typeof part === 'string')
        .flatMap(part => [...part.matchAll(HOST)].map(match => match[1]))
        .flatMap(name => {
          const found = entries.find(e => e.name.toLowerCase() === name);
          return found ? [new Ref(found.id)] : [];
        });
      return hosts.length ? new Mixed([...plain, ...hosts]) : result;
    }
    if (Array.isArray(item)) return item.map(inner => convert(inner, scope));
    if (typeof item !== 'object' || item === null)
      return (item as number | boolean | null | undefined) ?? null;
    return Object.fromEntries(
      Object.entries(item).map(([key, inner]) => [
        snake(key),
        convert(inner, scope),
      ])
    );
  };

  // ---- First all names, then everything that points at them
  const collect = (
    template: Raw,
    given: Raw,
    outer: Scope | null,
    path: Path
  ) => {
    const scope: Scope = { parameters: new Map(), template, open: new Set() };
    for (const [name, definition] of Object.entries(raw(template.parameters))) {
      const own = raw(given[name]);
      const preset = raw(definition).defaultValue;
      const result =
        'value' in own && outer
          ? convert(own.value, outer)
          : preset === undefined
            ? null
            : convert(preset, scope);
      scope.parameters.set(name.toLowerCase(), result ?? LATER);
    }
    gather(template.resources, scope, [...path, 'resources']);
    return scope;
  };

  const gather = (
    list: unknown,
    scope: Scope,
    path: Path,
    parent?: { type: string; name: string; id: string }
  ): void => {
    // Newer templates name their resources instead of listing them.
    const items: [string | number, unknown][] = Array.isArray(list)
      ? list.map((item, i) => [i, item])
      : Object.entries(raw(list));
    for (const [key, item] of items) {
      const own = raw(item);
      if (own.condition === false || typeof own.type !== 'string') continue;
      const nested = parent && !own.type.includes('.');
      const type = nested ? `${parent.type}/${own.type}` : own.type;
      const short = textOf(text(String(own.name ?? ''), scope)) || LATER;
      const name = nested ? `${parent.name}/${short}` : short;
      const id = idOf(type, name);
      const where = [...path, key];
      const properties = raw(own.properties);
      if (/^microsoft\.resources\/deployments$/i.test(type)) {
        entries.push({
          id,
          type: 'resources/deployments',
          name,
          symbol: String(key),
          raw: {},
          scope,
          path: where,
        });
        const inner = raw(properties.template);
        outputs.set(
          id,
          collect(inner, raw(properties.parameters), scope, [
            ...where,
            'properties',
            'template',
          ])
        );
        continue;
      }
      const owner = name.includes('/')
        ? idOf(
            type.split('/').slice(0, -1).join('/'),
            name.split('/').slice(0, -1).join('/')
          )
        : undefined;
      entries.push({
        id,
        type: type.toLowerCase().replace(/^microsoft\./, ''),
        name,
        symbol: String(key),
        raw: own,
        scope,
        path: where,
        parent: parent?.id ?? owner,
      });
      gather(own.resources, scope, [...where, 'resources'], { type, name, id });
      if (/^microsoft\.network\/virtualnetworks$/i.test(type))
        gather(
          (Array.isArray(properties.subnets) ? properties.subnets : []).map(
            subnet => ({ ...raw(subnet), type: 'subnets' })
          ),
          scope,
          [...where, 'properties', 'subnets'],
          { type, name, id }
        );
    }
  };
  const root = collect(raw(value), {}, null, []);

  const secrets: Secret[] = [];
  const search = (item: unknown, key: string, path: Path): void => {
    if (typeof item === 'string') {
      if (!item.startsWith('[') && isPlainSecret(key, item))
        secrets.push({ key, range: at(path) });
      return;
    }
    if (Array.isArray(item)) {
      item.forEach((inner, i) => search(inner, key, [...path, i]));
      return;
    }
    const entry = raw(item);
    if (typeof entry.name === 'string' && typeof entry.value === 'string') {
      search(entry.value, entry.name, [...path, 'value']);
      return;
    }
    for (const [name, inner] of Object.entries(entry))
      search(inner, name, [...path, name]);
  };
  for (const [name, item] of Object.entries(raw(root.template.parameters)))
    search(raw(item).defaultValue, name, ['parameters', name, 'defaultValue']);

  const typeOf = ({ type, raw: own, parent }: Entry): string => {
    if (type === 'web/sites' && /functionapp/i.test(String(own.kind)))
      return 'azurerm_linux_function_app';
    if (TYPES[type]) return TYPES[type];
    if (parent && find(parent)) return 'azurerm_child';
    return QUIET.test(type) ? 'azurerm_role_other' : `Microsoft.${type}`;
  };
  const resources = entries.map((entry): Resource => {
    const { raw: own, scope, path } = entry;
    search(own.properties, '', [...path, 'properties']);
    const { type, name, apiVersion, resources: _, properties, ...rest } = own;
    void [type, name, apiVersion];
    const body: Dict = {
      ...(convert(rest, scope) as Dict),
      ...(convert(properties ?? {}, scope) as Dict),
    };
    body.name = entry.name;
    body.count = isDict(body.copy) ? body.copy.count : null;
    body.depends_on = listOf(convert(own.dependsOn ?? [], scope)).map(item =>
      typeof item === 'string' ? target(item) : item
    );
    if (entry.parent && find(entry.parent)) body.parent = new Ref(entry.parent);
    return {
      id: entry.id,
      type: typeOf(entry),
      name: entry.name
        .split('/')
        .at(-1)!
        // What only the deployment knows says nothing on the map.
        .replace(/^(…[-_.]?)+|([-_.]?…)+$/g, ''),
      body,
      range: at(path),
    };
  });
  return networkOf('arm', resources, secrets);
};
