import { isPlainSecret, pointsAt } from './hosts';
import { isStore, lookOf, shortImage } from './looks';
import {
  dict,
  isDict,
  list,
  text,
  type Dict,
  type Path,
  type Source,
} from './source';
import type { Exit, Finding, Look, Need, Plan, Range, Station } from './types';

/** One object of the cluster, wherever it stood in the file. */
interface Item {
  kind: string;
  name: string;
  ns: string;
  value: Dict;
  spec: Dict;
  range: Range;
  at: (path: Path) => Range;
}

interface Setting {
  key: string;
  value: string;
  range: Range;
  /** Typed into the workload itself, not read from a ConfigMap or Secret. */
  literal?: boolean;
}

interface Workload {
  item: Item;
  station: Station;
  labels: Dict;
  settings: Setting[];
  /** Secrets it reads, with the line and the names of the variables. */
  secrets: Map<string, { range: Range; keys: string[] }>;
}

const TEMPLATE: Record<string, Path> = {
  Deployment: ['spec', 'template'],
  StatefulSet: ['spec', 'template'],
  DaemonSet: ['spec', 'template'],
  ReplicaSet: ['spec', 'template'],
  ReplicationController: ['spec', 'template'],
  Rollout: ['spec', 'template'],
  Job: ['spec', 'template'],
  CronJob: ['spec', 'jobTemplate', 'spec', 'template'],
  Pod: [],
};

/** `kind: List` holds more objects, everything else is one. */
const unpack = (source: Source): Item[] => {
  const open = (value: Dict, path: Path): Item[] => {
    const kind = text(value.kind);
    if (/List$/.test(kind) && Array.isArray(value.items))
      return value.items.flatMap((item, i) =>
        open(dict(item), [...path, 'items', i])
      );
    const meta = dict(value.metadata);
    return [
      {
        kind,
        name: text(meta.name) || text(meta.generateName) || kind,
        ns: text(meta.namespace) || 'default',
        value,
        spec: dict(value.spec),
        range: path.length ? source.at(path) : source.range,
        at: sub => source.at([...path, ...sub]),
      },
    ];
  };
  return open(dict(source.value), []);
};

/** Label selector with `matchLabels` and `matchExpressions`. */
const selects = (selector: unknown, labels: Dict): boolean => {
  const { matchLabels, matchExpressions } = dict(selector);
  return (
    Object.entries(dict(matchLabels)).every(([k, v]) => labels[k] === v) &&
    list(matchExpressions).every(entry => {
      const { key, operator, values } = dict(entry);
      const value = labels[text(key)];
      if (operator === 'Exists') return value !== undefined;
      if (operator === 'DoesNotExist') return value === undefined;
      const inside = list(values).includes(value);
      return operator === 'NotIn' ? !inside : inside;
    })
  );
};

const decode = (value: string): string => {
  try {
    return atob(value);
  } catch {
    return '';
  }
};

const HINTS: [RegExp, Look][] = [
  [/^(DATABASE|DB|POSTGRES|PG|MYSQL|MARIADB|MONGO)/i, 'db'],
  [/^(REDIS|CACHE|VALKEY|MEMCACHED)/i, 'cache'],
  [/^(RABBIT|AMQP|KAFKA|BROKER|NATS|QUEUE|CELERY_BROKER)/i, 'queue'],
];

export const readKubernetes = (sources: Source[]): Plan => {
  const items = sources.flatMap(unpack);
  const of = (kind: string) => items.filter(item => item.kind === kind);
  const find = (kind: string, ns: string, name: string) =>
    items.find(i => i.kind === kind && i.ns === ns && i.name === name);

  // What a ConfigMap or Secret contains, as far as the file shows it.
  const entries = (kind: string, ns: string, name: string) => {
    const value = find(kind, ns, name)?.value;
    if (!value) return [];
    const data = Object.entries(dict(value.data)).map(
      ([k, v]): [string, string] => [
        k,
        kind === 'Secret' ? decode(text(v)) : text(v),
      ]
    );
    const plain = Object.entries(dict(value.stringData)).map(
      ([k, v]): [string, string] => [k, text(v)]
    );
    return [...data, ...plain];
  };

  const read = (item: Item): Workload | null => {
    const path = TEMPLATE[item.kind];
    if (!path) return null;
    const template = path.reduce<Dict>(
      (value, key) => dict(value[key]),
      item.value
    );
    const pod = dict(template.spec);
    const settings: Setting[] = [];
    const secrets: Workload['secrets'] = new Map();
    const usesSecret = (name: string, range: Range, key = '') => {
      const known = secrets.get(name) ?? { range, keys: [] };
      if (key) known.keys.push(key);
      secrets.set(name, known);
    };

    for (const group of ['containers', 'initContainers'])
      list(pod[group]).forEach((entry, i) => {
        const container = dict(entry);
        const here = (...sub: Path) =>
          item.at([...path, 'spec', group, i, ...sub]);
        list(container.env).forEach((variable, j) => {
          const { name, value, valueFrom } = dict(variable);
          const key = text(name);
          const range = here('env', j);
          const from = dict(valueFrom);
          const config = dict(from.configMapKeyRef);
          const secret = dict(from.secretKeyRef);
          const lookup = (kind: string, ref: Dict) =>
            entries(kind, item.ns, text(ref.name)).find(
              ([k]) => k === ref.key
            )?.[1] ?? '';
          if (secret.name) usesSecret(text(secret.name), range, key);
          settings.push({
            key,
            value:
              text(value) ||
              lookup('ConfigMap', config) ||
              lookup('Secret', secret),
            range,
            literal: value !== undefined,
          });
        });
        list(container.envFrom).forEach((from, j) => {
          const range = here('envFrom', j);
          const config = text(dict(dict(from).configMapRef).name);
          const secret = text(dict(dict(from).secretRef).name);
          if (secret) usesSecret(secret, range);
          for (const [key, value] of [
            ...entries('ConfigMap', item.ns, config),
            ...entries('Secret', item.ns, secret),
          ])
            settings.push({ key, value, range });
        });
        for (const field of ['command', 'args'])
          settings.push({
            key: '',
            value: list(container[field]).map(text).join(' '),
            range: here(field),
          });
      });
    list(pod.volumes).forEach((entry, i) => {
      const volume = dict(entry);
      const range = item.at([...path, 'spec', 'volumes', i]);
      const secret = text(dict(volume.secret).secretName);
      if (secret) usesSecret(secret, range);
      for (const [, value] of entries(
        'ConfigMap',
        item.ns,
        text(dict(volume.configMap).name)
      ))
        settings.push({ key: '', value, range });
    });

    const first = dict(list(pod.containers)[0]);
    const image = text(first.image);
    const scaler = of('HorizontalPodAutoscaler').find(h => {
      const target = dict(h.spec.scaleTargetRef);
      return (
        h.ns === item.ns &&
        target.kind === item.kind &&
        target.name === item.name
      );
    });
    const copies = Number(
      scaler ? (scaler.spec.minReplicas ?? 1) : (item.spec.replicas ?? 1)
    );
    const job = item.kind === 'Job' || item.kind === 'CronJob';
    return {
      item,
      labels: dict(dict(template.metadata).labels),
      settings,
      secrets,
      station: {
        id: `${item.ns}/${item.kind}/${item.name}`,
        name: item.name,
        detail: `${copies > 1 ? `${copies}× ` : ''}${shortImage(image)}`,
        look: job ? 'job' : lookOf(image, item.name),
        lines: [item.ns],
        exits: list(pod.containers).flatMap(c =>
          list(dict(c).ports).flatMap((port): Exit[] => {
            const label = text(dict(port).hostPort);
            return label ? [{ label, range: item.range }] : [];
          })
        ),
        copies: Number.isFinite(copies) ? copies : 1,
        range: item.range,
      },
    };
  };
  const workloads = items.flatMap(item => read(item) ?? []);
  const findings: Finding[] = [];

  // ---- Services: the stable names in front of the workloads
  const services = of('Service').map(item => {
    const selector = Object.entries(dict(item.spec.selector));
    return {
      item,
      pods: selector.length
        ? workloads.filter(
            w =>
              w.item.ns === item.ns &&
              selector.every(([k, v]) => w.labels[k] === v)
          )
        : [],
      dangling: selector.length > 0,
    };
  });
  const addExit = (workload: Workload, label: string, range: Range) => {
    const { exits } = workload.station;
    if (label && !exits.some(exit => exit.label === label))
      exits.push({ label, range });
  };
  for (const { item, pods, dangling } of services) {
    if (/^(LoadBalancer|NodePort)$/.test(text(item.spec.type)))
      for (const port of list(item.spec.ports))
        for (const pod of pods) addExit(pod, text(dict(port).port), item.range);
    if (dangling && !pods.length)
      findings.push({
        id: 'service-without-pods',
        name: item.name,
        range: item.range,
      });
  }
  const behind = (ns: string, name: string) =>
    services.find(s => s.item.ns === ns && s.item.name === name)?.pods ?? [];

  // ---- Ingress and Gateway routes: public addresses
  for (const item of of('Ingress')) {
    const secure = list(item.spec.tls).length > 0;
    const enter = (host: string, backend: unknown) => {
      const { service, serviceName } = dict(backend);
      const name = text(dict(service).name) || text(serviceName);
      for (const pod of behind(item.ns, name))
        addExit(pod, host || (secure ? '443' : '80'), item.range);
    };
    enter('', item.spec.defaultBackend ?? item.spec.backend);
    for (const rule of list(item.spec.rules).map(dict))
      for (const path of list(dict(rule.http).paths))
        enter(text(rule.host), dict(path).backend);
  }
  for (const item of [...of('HTTPRoute'), ...of('GRPCRoute')])
    for (const rule of list(item.spec.rules))
      for (const ref of list(dict(rule).backendRefs).map(dict))
        for (const pod of behind(
          text(ref.namespace) || item.ns,
          text(ref.name)
        ))
          addExit(pod, text(list(item.spec.hostnames)[0]) || '443', item.range);

  // ---- Needs: whose address does a workload carry in its settings?
  const needs: Need[] = [];
  const add = (from: Workload, to: Workload, range: Range, guess = false) => {
    const [a, b] = [from.station.id, to.station.id];
    if (a === b || needs.some(n => n.from === a && n.to === b)) return;
    needs.push({ from: a, to: b, range, ...(guess && { guess }) });
  };
  for (const from of workloads)
    for (const { item, pods } of services) {
      const full = `\\.${item.ns}(?:\\.svc(?:\\.[\\w-]+)*)?`;
      const suffix = item.ns === from.item.ns ? `(?:${full})?` : full;
      const setting = from.settings.find(s =>
        pointsAt(s.key, s.value, item.name, suffix)
      );
      if (setting) for (const to of pods) add(from, to, setting.range);
    }

  // The address often sits in a Secret this file does not contain. If the
  // variable says "database" and there is only one, that is a good guess.
  for (const from of workloads)
    for (const { keys, range } of from.secrets.values())
      for (const [pattern, look] of HINTS) {
        if (from.station.look === look || !keys.some(k => pattern.test(k)))
          continue;
        const stores = workloads.filter(
          w => w.item.ns === from.item.ns && w.station.look === look
        );
        if (stores.length === 1) add(from, stores[0], range, true);
      }

  // ---- Network policies: is the way there open at all?
  const policies = of('NetworkPolicy');
  const nsLabels = (ns: string): Dict => {
    const space = of('Namespace').find(item => item.name === ns);
    return {
      ...dict(dict(space?.value.metadata).labels),
      'kubernetes.io/metadata.name': ns,
    };
  };
  const blockedBy = (
    inside: Workload,
    outside: Workload,
    direction: 'Ingress' | 'Egress'
  ): Item | undefined => {
    const [rules, peers] =
      direction === 'Ingress' ? ['ingress', 'from'] : ['egress', 'to'];
    const applied = policies.filter(policy => {
      const types = list(policy.spec.policyTypes);
      const counts = types.length
        ? types.includes(direction)
        : direction === 'Ingress' || policy.spec.egress !== undefined;
      return (
        counts &&
        policy.ns === inside.item.ns &&
        selects(policy.spec.podSelector, inside.labels)
      );
    });
    const open = applied.some(policy =>
      list(policy.spec[rules]).some(rule => {
        const allowed = list(dict(rule)[peers]);
        return (
          !allowed.length ||
          allowed.map(dict).some(peer => {
            if (peer.ipBlock) return false;
            const space = peer.namespaceSelector
              ? selects(peer.namespaceSelector, nsLabels(outside.item.ns))
              : policy.ns === outside.item.ns;
            return (
              space &&
              (!peer.podSelector || selects(peer.podSelector, outside.labels))
            );
          })
        );
      })
    );
    return open ? undefined : applied[0];
  };
  const byId = new Map(workloads.map(w => [w.station.id, w]));
  for (const need of needs) {
    const [from, to] = [byId.get(need.from)!, byId.get(need.to)!];
    const policy =
      blockedBy(to, from, 'Ingress') ?? blockedBy(from, to, 'Egress');
    if (!policy) continue;
    need.cut = true;
    findings.push({
      id: 'policy-blocks',
      from: from.item.name,
      to: to.item.name,
      policy: policy.name,
      range: policy.range,
    });
  }

  // ---- Everything else worth knowing
  const open = workloads.filter(
    w => isStore(w.station.look) && w.station.exits.length
  );
  if (open.length)
    findings.unshift({
      id: 'open-store',
      users: open.map(w => w.item.name),
      exits: open.map(w => w.station.exits[0].label),
      redis: false,
      range: open[0].station.exits[0].range,
    });
  const plain = workloads.flatMap(w =>
    w.settings
      .filter(s => s.literal && isPlainSecret(s.key, s.value))
      .map(s => ({ w, ...s }))
  );
  if (plain.length)
    findings.push({
      id: 'plain-secret',
      users: [...new Set(plain.map(p => p.w.item.name))],
      key: plain[0].key,
      range: plain[0].range,
    });
  for (const { item } of workloads) {
    const name = text(item.spec.serviceName);
    if (name && !find('Service', item.ns, name))
      findings.push({
        id: 'missing-service',
        station: item.name,
        name,
        range: item.at(['spec', 'serviceName']),
      });
  }
  const missing = new Map<string, { users: string[]; range: Range }>();
  for (const { item, secrets } of workloads)
    for (const [name, { range }] of secrets) {
      if (find('Secret', item.ns, name) || provided(items, item.ns, name))
        continue;
      const known = missing.get(name) ?? { users: [], range };
      known.users.push(item.name);
      missing.set(name, known);
    }
  for (const [name, { users, range }] of missing)
    findings.push({ id: 'missing-secret', users, name, range });
  const single = workloads.filter(
    w =>
      /^(Deployment|StatefulSet|Pod|Rollout)$/.test(w.item.kind) &&
      w.station.copies === 1
  );
  if (single.length)
    findings.push({
      id: 'single-copy',
      users: single.map(w => w.item.name),
      range: single[0].item.at(['spec', 'replicas']),
    });
  if (!policies.length && workloads.length > 1)
    findings.push({ id: 'no-policies' });

  const spaces = [...new Set(workloads.map(w => w.item.ns))];
  return {
    format: 'kubernetes',
    stations: workloads.map(w => w.station),
    lines: spaces.map(id => ({ id, name: id })),
    needs,
    findings,
  };
};

/** Operators that create a Secret with the given name later on. */
const provided = (items: Item[], ns: string, name: string): boolean =>
  items.some(
    item =>
      item.ns === ns &&
      /^(ExternalSecret|SealedSecret|Certificate|VaultStaticSecret)$/.test(
        item.kind
      ) &&
      (item.name === name ||
        text(dict(item.spec.target).name) === name ||
        text(item.spec.secretName) === name)
  );

export const isKubernetes = (value: unknown): boolean =>
  isDict(value) &&
  typeof value.apiVersion === 'string' &&
  typeof value.kind === 'string';
