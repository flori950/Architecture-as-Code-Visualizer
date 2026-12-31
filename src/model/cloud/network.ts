import { isStore, lookOf, shortImage } from '../looks';
import type {
  Exit,
  Finding,
  Format,
  Line,
  Look,
  Need,
  Plan,
  Range,
  Station,
} from '../types';
import { canonical, isServed, kindOf, providerOf, PUBLIC } from './catalog';
import {
  isDict,
  isOutside,
  listOf,
  mentions,
  Mixed,
  textOf,
  type Dict,
  type Mention,
  type Value,
} from './values';

/** One block of cloud code, translated into Terraform's vocabulary. */
export interface Resource {
  id: string;
  type: string;
  name: string;
  body: Dict;
  range: Range;
}

export interface Secret {
  key: string;
  range: Range;
}

/** What these attributes mention is not needed to keep going. */
const SILENT =
  /^(depends_on|tags|tags_all|access_logs|logging|logging_config|redrive_policy|redrive_allow_policy|dead_letter_config|dead_letter_queue|assume_role_policy(_document)?|diagnostics_profile|boot_diagnostics|s3_bucket|code|replication_configuration|lifecycle|provisioner|connection|alarm_actions)$/;
const GENERIC = /^(main|this|default|example|primary|current|resource)$/i;
const WORLD = /^(0\.0\.0\.0\/0|::\/0|\*|internet|any)$/i;

/** Names people give things, wherever the provider wants to have them. */
const givenName = (body: Dict): string => {
  const tags = isDict(body.tags) ? body.tags : {};
  const tag = listOf(body.tags)
    .filter(isDict)
    .find(item => textOf(item.key) === 'Name');
  return (
    [
      tags.Name,
      tags.name,
      tag?.value,
      body.name,
      body.identifier,
      body.cluster_identifier,
      body.function_name,
      body.bucket,
      body.bucket_name,
    ]
      .map(textOf)
      .find(Boolean) ?? ''
  );
};

/** The first value for a key, however deep it is nested. */
const deep = (value: Value | undefined, key: string): Value | undefined => {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = deep(item, key);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  if (!isDict(value)) return undefined;
  if (key in value) return value[key];
  return deep(Object.values(value), key);
};
const isOn = (value: Value | undefined) =>
  /^(true|enabled|public)$/i.test(textOf(value));

/** Azure's switch that closes a service for everybody outside. */
const isShut = (body: Dict) =>
  /^(false|disabled)$/i.test(
    textOf(body.public_network_access_enabled) ||
      textOf(body.public_network_access)
  );

interface Rule {
  /** `80`, `8000–8100`, or `*` for every port. */
  port: string;
  world: boolean;
  /** Other groups that are let in. */
  from: string[];
  range: Range;
}

/** One inbound rule of a firewall, in the words of any provider. */
const ruleOf = (raw: Dict, where: Range): Rule[] => {
  // Azure keeps the interesting part one level deeper.
  const rule = isDict(raw.properties) ? { ...raw, ...raw.properties } : raw;
  const pick = (...keys: string[]) =>
    keys.flatMap(key => listOf(rule[key])).filter(v => v !== '');
  const outbound =
    /^(egress|out)/i.test(textOf(rule.type) || textOf(rule.direction)) ||
    /^deny$/i.test(textOf(rule.access));
  const protocol = textOf(rule.protocol ?? rule.ip_protocol).toLowerCase();
  if (outbound || /icmp/.test(protocol)) return [];
  const sources = pick(
    'cidr_blocks',
    'ipv6_cidr_blocks',
    'cidr_ipv4',
    'cidr_ipv6',
    'cidr_ip',
    'source_address_prefix',
    'source_address_prefixes',
    'source_addresses',
    'source_ranges',
    'source_ips',
    'remote'
  );
  const world = sources.some(source => WORLD.test(textOf(source)));
  const from = [
    'security_groups',
    'source_security_group_id',
    'referenced_security_group_id',
    'remote',
  ].flatMap(key => mentions(rule[key] ?? null).map(({ ref }) => ref.to));

  const range = (low: string, high: string) =>
    !low || low === '*' || (low === '0' && /^(0|65535|)$/.test(high))
      ? '*'
      : high && high !== low
        ? `${low}–${high}`
        : low;
  const nested =
    [...listOf(rule.tcp), ...listOf(rule.udp)].find(isDict) ?? rule;
  const single = [
    ...pick(
      'destination_port_range',
      'destination_port_ranges',
      'port',
      'port_range',
      'ports'
    ),
    ...listOf(rule.allow)
      .filter(isDict)
      .flatMap(allow => listOf(allow.ports)),
  ].map(textOf);
  const ports =
    protocol === '-1'
      ? ['*']
      : single.length
        ? single.map(port =>
            range(port.split('-')[0], port.split('-')[1] ?? '')
          )
        : [
            range(
              textOf(nested.port_min) || textOf(rule.from_port),
              textOf(nested.port_max) || textOf(rule.to_port)
            ),
          ];
  return ports.map(port => ({ port, world, from, range: where }));
};

const RULE_KEYS = [
  'ingress',
  'security_group_ingress',
  'security_rule',
  'security_rules',
  'inbound_rule',
  'rule',
];
/** Where load balancers of all providers write down the port they listen on. */
const PORT_KEYS = [
  'port',
  'lb_port',
  'load_balancer_port',
  'frontend_port',
  'listen_port',
  'entry_port',
  'port_range',
];

const LISTENERS = [
  'listener',
  'listeners',
  'forwarding_rule',
  'load_balancing_rules',
  'frontend_ports',
];

const portsIn = (body: Dict): string[] =>
  PORT_KEYS.flatMap(key =>
    listOf(body[key]).flatMap(value =>
      isDict(value) ? portsIn({ ...value, name: null }) : [textOf(value)]
    )
  )
    .map(port => port.replace(/^(\d+)-\1$/, '$1').replace('-', '–'))
    .filter(port => /^\d/.test(port));

const countOf = (body: Dict): number => {
  const each = body.for_each;
  const size = Array.isArray(each)
    ? each.length
    : isDict(each)
      ? Object.keys(each).length
      : 0;
  const number = [
    body.count,
    body.desired_count,
    body.desired_capacity,
    body.min_size,
    body.instances,
    body.vm_count,
  ]
    .map(value => Number(textOf(value)))
    .find(n => n > 0);
  return Math.max(1, size, number ?? 1);
};

const unique = <T>(items: Iterable<T>): T[] => [...new Set(items)];

/** Text that can be compared, also for names that come from outside. */
const wordOf = (value: Value | undefined): string =>
  isOutside(value) ? value.to : textOf(value);
/** `table_name`, but also plain `name` */
const nameKeys = (type: string) =>
  /(dynamodb|sqs|sns|s3|kinesis|storage|pubsub|cosmos|secret)/.test(type)
    ? [
        'name',
        'table_name',
        'queue_name',
        'topic_name',
        'bucket',
        'bucket_name',
      ]
    : [];
/** Every word in the settings and rights that a station is started with. */
const settingsOf = (value: Value, inside = false): string[] => {
  if (Array.isArray(value)) return value.flatMap(v => settingsOf(v, inside));
  if (value instanceof Mixed)
    return value.parts.flatMap(part => settingsOf(part, inside));
  if (isDict(value))
    return Object.entries(value).flatMap(([key, item]) =>
      settingsOf(
        item,
        inside || /^(environment|variables|env|policies|globals)$/.test(key)
      )
    );
  const word = inside ? wordOf(value) : '';
  return word.length > 3 ? [word] : [];
};

/** From resources to stations, lines and the needs between them. */
export const networkOf = (
  format: Format,
  resources: Resource[],
  secrets: Secret[]
): Plan => {
  const all = new Map(resources.map(r => [r.id, r]));
  const kind = (id: string) => {
    const resource = all.get(id);
    return resource && kindOf(resource.type);
  };
  const roleOf = (id: string) => kind(id)?.role;
  const typeOf = (id: string) => canonical(all.get(id)?.type ?? '');

  // ---- Who mentions whom, and who needs whom
  const mentioned = new Map<string, Mention[]>(
    resources.map(r => [
      r.id,
      mentions(r.body).filter(m => all.has(m.ref.to) && m.ref.to !== r.id),
    ])
  );
  const edges = new Map<string, Set<string>>(
    resources.map(r => [r.id, new Set<string>()])
  );
  /** Resources that belong to another one, by their owner. */
  const extras = new Map<string, string[]>();
  const link = (from: string, to: string) => {
    if (from !== to) edges.get(from)?.add(to);
  };
  for (const { id, type } of resources) {
    const own = kindOf(type);
    if (!own) continue;
    const loud = mentioned.get(id)!.filter(
      ({ path, ref }) =>
        !path.some(key => SILENT.test(key)) &&
        // Letting somebody in is not the same as needing them.
        !/security_group/.test(ref.path[0] ?? '')
    );
    const at = (keys: string[]) =>
      loud.filter(({ path }) => keys.includes(path[0]));
    if (/^(station|part|nic)$/.test(own.role))
      for (const { ref, path } of loud) {
        const role = roleOf(ref.to) ?? '';
        // A schedule serves a function, but a mere task runs because of it.
        if (isServed(type, path) && /^(station|wire)$/.test(role))
          link(ref.to, id);
        // The right to hand over a role is not the right to use it.
        else if (!(/policy/.test(type) && /iam_role$/.test(typeOf(ref.to))))
          link(id, ref.to);
        // Whoever wants the card wants the server it is plugged into.
        if (role === 'nic' && path.some(key => /network_interface/.test(key)))
          link(ref.to, id);
      }
    if (own.role === 'wire') {
      for (const { ref } of at(own.front)) link(ref.to, id);
      for (const { ref } of at(own.back)) link(id, ref.to);
    }
    if (own.role === 'extra') {
      const owners = at(own.owner);
      for (const { ref } of owners) {
        link(ref.to, id);
        extras.set(ref.to, [...(extras.get(ref.to) ?? []), id]);
      }
      // A bucket policy names who may come in, not what the bucket needs.
      if (type !== 'aws_s3_bucket_policy')
        for (const mention of loud)
          if (!owners.includes(mention)) link(id, mention.ref.to);
    }
  }

  /**
   * Stations at the other end, straight or through wires and parts, each with
   * the role that opens the way, if it takes one.
   */
  const reached = (start: string) => {
    const found = new Map<string, string | undefined>();
    const seen = new Set([start]);
    const walk = (queue: string[], via?: string): string[] => {
      const rights: string[] = [];
      for (let i = 0; i < queue.length; i += 1)
        for (const next of edges.get(queue[i]) ?? []) {
          if (seen.has(next)) continue;
          if (!via && /_iam_/.test(typeOf(next))) {
            rights.push(next);
            continue;
          }
          seen.add(next);
          const role = roleOf(next);
          if (role === 'station') found.set(next, via);
          else if (role && /^(wire|part|extra|nic)$/.test(role))
            queue.push(next);
        }
      return rights;
    };
    // What the settings say counts more than what the rights allow.
    const rights = walk([start]);
    for (const right of rights) {
      seen.add(right);
      walk([right], right);
    }
    return found;
  };

  /** `data "aws_vpc"` may only look up a network that stands next to it. */
  const originOf = (net: string): string => {
    const other = mentioned.get(net)!.find(({ path }) => path[0] === 'id');
    return other && roleOf(other.ref.to) === 'net' ? other.ref.to : net;
  };

  /** Networks, subnets and firewalls around a station. */
  const around = (start: string) => {
    const seen = new Set([start]);
    const queue = [start];
    for (let i = 0; i < queue.length; i += 1) {
      const id = queue[i];
      const role = roleOf(id);
      const next = [
        ...mentioned
          .get(id)!
          // Rules name the addresses of other networks as well.
          .filter(({ path }) => role !== 'guard' || !/gress|rule/.test(path[0]))
          .map(m => m.ref.to),
        ...(extras.get(id) ?? []),
      ];
      for (const to of next) {
        const target = roleOf(to);
        if (seen.has(to) || !target || /_iam_/.test(typeOf(to))) continue;
        if (!/^(net|place|guard|nic|part|extra)$/.test(target)) continue;
        // A firewall rule may name other groups, those are not our own.
        if (role === 'guard' && target !== 'net') continue;
        if (role === 'net') continue;
        seen.add(to);
        queue.push(to);
      }
    }
    const nodes = [...seen].slice(1);
    const having = (role: string) => nodes.filter(id => roleOf(id) === role);
    const nets = unique(having('net').map(originOf));
    return { nodes, nets, guards: having('guard') };
  };

  const rules = new Map(
    resources
      .filter(r => /guard|extra/.test(kindOf(r.type)?.role ?? ''))
      .map(({ id, body, range }): [string, Rule[]] => {
        const inline = RULE_KEYS.flatMap(key => listOf(body[key])).filter(
          isDict
        );
        const self = body.allow || body.source_ranges ? [body] : [];
        const attached = (extras.get(id) ?? []).map(extra => all.get(extra)!);
        return [
          id,
          [
            ...inline.flatMap(rule => ruleOf(rule, range)),
            ...attached.flatMap(extra => ruleOf(extra.body, extra.range)),
            ...self.flatMap(rule => ruleOf(rule, range)),
          ],
        ];
      })
  );

  // ---- Stations
  const places = resources.filter(r => kindOf(r.type)?.role === 'station');
  /** Stores by the name that others know them by. */
  const called = new Map<string, string[]>();
  for (const { id, type, body } of places)
    for (const word of unique(nameKeys(type).map(key => wordOf(body[key]))))
      if (word) called.set(word, [...(called.get(word) ?? []), id]);
  const surroundings = new Map(places.map(r => [r.id, around(r.id)]));
  const isPublic = (r: Resource): boolean => {
    const type = canonical(r.type);
    const { nodes } = surroundings.get(r.id)!;
    const near = [r, ...nodes.map(id => all.get(id)!)].filter(
      n => !/^(net|guard)$/.test(kindOf(n.type)?.role ?? '')
    );
    const own = deep(r.body, 'associate_public_ip_address');
    if (own !== undefined && textOf(own) === 'false') return false;
    if (/^(hcloud_server|digitalocean_droplet)$/.test(type)) return true;
    return near.some(
      ({ type: other, body }) =>
        /_eip(_association)?$|floating_ip$/.test(other) ||
        isOn(deep(body, 'associate_public_ip_address')) ||
        isOn(deep(body, 'assign_public_ip')) ||
        isOn(deep(body, 'map_public_ip_on_launch')) ||
        isOn(body.publicly_accessible) ||
        deep(body, 'public_ip_address_id') instanceof Object ||
        deep(body, 'public_ip_address') instanceof Object ||
        deep(body, 'public_ipaddress') instanceof Object ||
        deep(body, 'access_config') !== undefined
    );
  };
  /** Doors to the outside, each with the rule that opens it. */
  const openPorts = (r: Resource): Exit[] => {
    const { guards, nodes } = surroundings.get(r.id)!;
    const walls = [
      ...guards,
      ...nodes.filter(id => /firewall$/.test(typeOf(id)) && rules.has(id)),
    ];
    // Without a firewall these servers are open by default. If there is one
    // that finds its servers by label, we do not know which ones it means.
    if (!walls.length && /^(hcloud_server|digitalocean_droplet)$/.test(r.type))
      return resources.some(other => /_firewall$/.test(other.type)) ||
        Object.keys(r.body).some(key => /firewall/.test(key))
        ? [{ label: '@public', range: r.range }]
        : [{ label: '*', range: r.range }];
    const doors = new Map<string, Range>();
    for (const rule of walls.flatMap(id => rules.get(id) ?? []))
      if (rule.world && !doors.has(rule.port)) doors.set(rule.port, rule.range);
    const wide = doors.get('*');
    return wide
      ? [{ label: '*', range: wide }]
      : [...doors].map(([label, range]) => ({ label, range }));
  };
  const exitsOf = (r: Resource, look: Look): Exit[] => {
    const type = canonical(r.type);
    const { body } = r;
    const door = (label: string, range = r.range): Exit[] => [{ label, range }];
    if (type === 'aws_lambda_function') {
      const open = (extras.get(r.id) ?? []).some(
        id =>
          all.get(id)!.type === 'aws_lambda_function_url' &&
          /^none$/i.test(
            textOf(all.get(id)!.body.authorization_type) ||
              textOf(all.get(id)!.body.auth_type)
          )
      );
      return open || body.events_without_api ? door('443') : [];
    }
    if (type === 'aws_s3_bucket') {
      const site =
        body.website ||
        body.website_configuration ||
        /public/i.test(textOf(body.acl) || textOf(body.access_control));
      return site ||
        (extras.get(r.id) ?? []).some(id => /website/.test(all.get(id)!.type))
        ? door('80')
        : [];
    }
    if (type === 'azurerm_container_app')
      return isOn(deep(body.ingress, 'external_enabled')) ||
        isOn(deep(body, 'external'))
        ? door('443')
        : [];
    if (PUBLIC.has(type)) {
      const closed =
        /private|internal/i.test(
          textOf(body.ingress) || textOf(deep(body, 'types'))
        ) || isShut(body);
      return closed ? [] : door('443');
    }
    if (look === 'web' && !/instance|server|container|service/.test(type)) {
      const internal =
        isOn(body.internal) ||
        /^(internal|private)/i.test(
          textOf(body.scheme) ||
            textOf(body.load_balancing_scheme) ||
            textOf(body.type)
        ) ||
        (/^azurerm/.test(type) && !isPublic(r));
      if (internal) return [];
      const listening = [
        body,
        ...LISTENERS.flatMap(key => listOf(body[key]))
          .filter(isDict)
          // Modules take them by name: `listeners = { web = { port = 80 } }`
          .flatMap(entry => [entry, ...Object.values(entry).filter(isDict)]),
        ...[...(edges.get(r.id) ?? [])]
          .filter(id => /listener$|rule$|service$/.test(typeOf(id)))
          .map(id => all.get(id)!.body),
      ]
        .map(b => (isDict(b.properties) ? { ...b, ...b.properties } : b))
        .flatMap(portsIn);
      const doors = listening.length
        ? unique(listening).flatMap(port => door(port))
        : openPorts(r);
      return doors.length ? doors : door('@public');
    }
    // Databases of Azure and Google open up by address range.
    const everyone = (extras.get(r.id) ?? [])
      .map(id => all.get(id)!)
      .find(
        ({ body: wall }) =>
          textOf(wall.start_ip_address) === '0.0.0.0' &&
          textOf(wall.end_ip_address) === '255.255.255.255'
      );
    const networks = listOf(deep(body, 'authorized_networks')).filter(isDict);
    const isListed =
      /public/.test(textOf(body.service_endpoints)) && !body.allowlist;
    if (everyone || isListed || networks.some(n => WORLD.test(textOf(n.value))))
      return isShut(body) ? [] : door('@public', everyone?.range);
    return isPublic(r) ? openPorts(r) : [];
  };

  const provider =
    resources.map(r => providerOf(r.type)).find(Boolean) ?? 'Cloud';
  const homeOf = (r: Resource) => `@${providerOf(r.type) ?? provider}`;
  const labelOf = (r: Resource) => {
    const own = kindOf(r.type);
    return own?.role === 'station' ? own.label : r.type;
  };
  const nameOf = (r: Resource) =>
    !r.name || GENERIC.test(r.name) ? givenName(r.body) || labelOf(r) : r.name;
  const names = new Map(places.map(r => [r.id, nameOf(r)]));
  for (const r of places) {
    const twins = places.filter(
      other => names.get(other.id) === names.get(r.id)
    );
    if (twins.length < 2) continue;
    // `orders` may be a function, a table and a queue at the same time.
    for (const twin of twins) {
      const label = labelOf(twin);
      if (!label.startsWith('@') && names.get(twin.id) !== label)
        names.set(twin.id, `${names.get(twin.id)} ${label}`);
    }
  }

  const stations = places.map((r): Station => {
    const own = kindOf(r.type)!;
    if (own.role !== 'station') throw new Error(r.type);
    const { body } = r;
    const name = names.get(r.id)!;
    const image = textOf(deep(body, 'image'));
    const guess =
      own.label === '@module' && /s3|bucket|storage/i.test(name)
        ? 'files'
        : lookOf(own.label === 'Container' ? image : '', name);
    // A server called `redis` is a cache, whatever it runs on.
    const look = own.look === 'app' && isStore(guess) ? guess : own.look;
    const instances = (extras.get(r.id) ?? []).filter(id =>
      /_instance$/.test(typeOf(id))
    );
    const copies = Math.max(
      countOf(body),
      ...[instances.reduce((n, id) => n + countOf(all.get(id)!.body), 0)]
    );
    const about = own.about
      .map(key => {
        const text = (
          textOf(body[key]) || textOf(deep(body, key))
        ).toLowerCase();
        if (key === 'protocol_type') return text.toUpperCase();
        // `MYSQL_8_0` → `mysql 8.0`
        return key === 'database_version'
          ? text.replace('_', ' ').replace(/_(?=\d)/g, '.')
          : shortImage(text).replace(/^(standard_|databases-for-)/, '');
      })
      .find(Boolean);
    const { nets } = surroundings.get(r.id)!;
    return {
      id: r.id,
      name,
      detail: own.label.startsWith('@')
        ? own.label
        : [
            copies > 1 ? `${copies}×` : '',
            name === own.label ? '' : own.label,
            // A bare version number needs the kind in front of it.
            about &&
            !own.label.toLowerCase().includes(about) &&
            !(name === own.label && /^[\d.]+$/.test(about))
              ? about
              : '',
          ]
            .filter(Boolean)
            .join(' '),
      look,
      lines: nets.length ? nets : [homeOf(r)],
      exits: exitsOf(r, look),
      copies,
      range: r.range,
    };
  });
  const station = new Map(stations.map(s => [s.id, s]));

  // ---- Needs
  const ways = new Map(places.map(r => [r.id, reached(r.id)]));
  const needs: Need[] = places.flatMap(({ id: from, range }) =>
    [...ways.get(from)!]
      // Ten functions often share a role that allows what one of them needs.
      .filter(
        ([to, role]) =>
          !role ||
          !places.some(
            ({ id, body }) =>
              id !== from &&
              ways.get(id)!.has(to) &&
              !ways.get(id)!.get(to) &&
              mentions(body).some(m => m.ref.to === role)
          )
      )
      // One bucket keeps the logs of the other, it runs fine without it.
      .filter(([to]) =>
        [from, to].some(id => station.get(id)!.look !== 'files')
      )
      .map(([to]): Need => ({ from, to, range }))
  );
  const has = (from: string, to: string) =>
    needs.some(n => n.from === from && n.to === to);
  // The same name in two places connects them just like a reference.
  for (const r of places)
    for (const word of settingsOf(r.body)) {
      const owners = called.get(word) ?? [];
      if (owners.length !== 1 || owners[0] === r.id) continue;
      if (!has(r.id, owners[0]) && !has(owners[0], r.id))
        needs.push({ from: r.id, to: owners[0], range: r.range });
    }
  for (const r of places)
    for (const { ref, path } of mentioned.get(r.id)!) {
      const target = station.get(ref.to);
      if (path[0] !== 'depends_on' || !target || !isStore(target.look))
        continue;
      if (/^(web|files)$/.test(station.get(r.id)!.look)) continue;
      if (!has(r.id, ref.to) && !has(ref.to, r.id))
        needs.push({ from: r.id, to: ref.to, range: r.range });
    }
  // Two services in different groups, and one group lets the other in.
  const members = (guard: string) =>
    places.filter(r => surroundings.get(r.id)!.guards.includes(guard));
  for (const [guard, list] of rules)
    for (const other of unique(list.flatMap(rule => rule.from))) {
      if (guard === other) continue;
      const pairs = members(other)
        .filter(({ id }) => !isStore(station.get(id)!.look))
        .flatMap(a => members(guard).map(b => ({ from: a.id, to: b.id })))
        .filter(({ from, to }) => from !== to);
      // As soon as one known need explains the rule, there is nothing to guess.
      if (pairs.some(({ from, to }) => has(from, to))) continue;
      for (const { from, to } of pairs)
        if (!has(to, from))
          needs.push({ from, to, guess: true, range: station.get(to)!.range });
    }

  // ---- Lines: inside a network, or on the line of the provider
  const findings: Finding[] = [];
  const bridges = resources.some(r => kindOf(r.type)?.role === 'bridge');
  for (const need of needs) {
    const [a, b] = [station.get(need.from)!, station.get(need.to)!];
    if (a.lines.some(line => b.lines.includes(line))) continue;
    const isHome = (s: Station) => s.lines.every(line => line.startsWith('@'));
    if (isHome(a) !== isHome(b)) {
      const [inside, outside] = isHome(a) ? [b, a] : [a, b];
      inside.lines = [...inside.lines, outside.lines[0]];
    } else if (!isHome(a) && !bridges && !b.exits.length) {
      need.cut = true;
      findings.push({
        id: 'no-transfer',
        from: a.name,
        to: b.name,
        range: need.range ?? a.range,
      });
    }
  }
  const used = unique(stations.flatMap(s => s.lines));
  const lines = used
    .map((id): Line => {
      const net = all.get(id);
      if (!net) return { id, name: id.slice(1) };
      const name = GENERIC.test(net.name)
        ? givenName(net.body) || (provider === 'Azure' ? 'VNet' : 'VPC')
        : net.name;
      return { id, name, range: net.range };
    })
    .sort((a, b) => Number(a.id[0] === '@') - Number(b.id[0] === '@'));

  // ---- What stands out
  const open = stations.filter(
    s => s.exits.length && /^(db|cache|queue)$/.test(s.look)
  );
  if (open.length)
    findings.push({
      id: 'open-store',
      users: open.map(s => s.name),
      exits: unique(open.flatMap(s => s.exits.map(exit => exit.label))),
      redis: false,
      range: open[0].exits[0].range,
    });
  for (const port of ['*', '22', '3389']) {
    const doors = stations.flatMap(s =>
      s.exits.filter(e => e.label === port).map(e => ({ ...e, name: s.name }))
    );
    if (doors.length)
      findings.push({
        id: 'open-admin',
        users: doors.map(d => d.name),
        port,
        range: doors[0].range,
      });
  }
  for (const key of unique(secrets.map(secret => secret.key)))
    findings.push({
      id: 'plain-secret',
      users: [],
      key,
      range: secrets.find(secret => secret.key === key)!.range,
    });
  const strange = resources.filter(r => !kindOf(r.type));
  if (strange.length)
    findings.push({
      id: 'left-out',
      types: unique(strange.map(r => r.type)),
      range: strange[0].range,
    });

  return { format, stations, lines, needs, findings };
};
