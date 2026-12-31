import { isPlainSecret, pointsAt } from './hosts';
import { isStore, lookOf, shortImage } from './looks';
import { dict, isDict, list, text, type Dict, type Source } from './source';
import type { Exit, Finding, Need, Plan, Range, Station } from './types';

interface Service extends Station {
  env: [key: string, value: string][];
  image: string;
}

/** `${PORT:-8080}` → `8080`, `${PORT}` → `PORT`, also inside each other */
const fill = (value: string): string => {
  const next = value.replace(
    /\$\{(\w+)(?::?([-?+])([^{}]*))?\}|\$(\w+)/g,
    (_, name: string, mark: string, extra: string, bare: string) =>
      mark === '-' ? extra : (name ?? bare)
  );
  return next === value ? value : fill(next);
};

/** What to call an image whose name is only known once it is built. */
const imageName = (service: Dict, name: string): string => {
  const raw = text(service.image);
  const image = shortImage(fill(raw));
  const isVague = /[$}]/.test(raw.replace(/\$\{\w+:?-[^}]*\}/g, ''));
  if (image && (!isVague || /^\$\{?\w+\}?$/.test(raw))) return image;
  if (service.build) return '@build';
  // `${REGISTRY}/${NAME}:${VERSION}-cart` only tells us that it is `cart`.
  const known = raw.replace(/\$\{?\w+[^}]*\}?/g, '').replace(/^\W+|\W+$/g, '');
  return known === name ? '' : shortImage(known);
};

const isLocal = (host: string) => /^\[?(127\.|localhost|::1)/.test(host);

/** The published side of a `ports` entry, or nothing if only this machine sees it. */
const publishedPort = (entry: unknown): string | null => {
  if (isDict(entry)) {
    if (isLocal(text(entry.host_ip))) return null;
    return text(entry.published) || text(entry.target) || null;
  }
  const plain = fill(text(entry)).split('/')[0];
  const match = /^(?:(\[[^\]]+\]|[^:]+):)?([^:]*):([^:]+)$/.exec(plain);
  if (!match) return plain || null;
  if (match[1] && isLocal(match[1])) return null;
  return match[2] || match[3];
};

const environment = (value: unknown): [string, string][] =>
  isDict(value)
    ? Object.entries(value).map(([key, v]) => [key, text(v)])
    : list(value).map(entry => {
        const [key, ...rest] = text(entry).split('=');
        return [key, rest.join('=')];
      });

export const readCompose = (source: Source): Plan => {
  const root = dict(source.value);
  const raw = dict(root.services);
  const names = Object.keys(raw);
  const networks = dict(root.networks);
  const at = (...path: string[]) => source.at(['services', ...path]);

  // `network_mode: service:x` moves a container into the network of another.
  const linesOf = (name: string, seen: string[] = []): string[] => {
    const service = dict(raw[name]);
    const mode = text(service.network_mode);
    const other = /^(?:service|container):(.+)$/.exec(mode)?.[1];
    if (other && raw[other] && !seen.includes(other))
      return linesOf(other, [...seen, name]);
    if (mode) return [mode === 'bridge' ? 'default' : mode];
    const own = isDict(service.networks)
      ? Object.keys(service.networks)
      : list(service.networks).map(text).filter(Boolean);
    return own.length ? [...new Set(own)] : ['default'];
  };

  const services = names.map((name): Service => {
    const service = dict(raw[name]);
    const image = fill(text(service.image));
    const exits = list(service.ports).flatMap((entry): Exit[] => {
      const label = publishedPort(entry);
      return label ? [{ label, range: at(name, 'ports') }] : [];
    });
    const copies = Number(dict(service.deploy).replicas ?? service.scale ?? 1);
    return {
      id: name,
      name,
      image,
      detail: imageName(service, name),
      look: lookOf(image, name),
      lines: linesOf(name),
      exits,
      copies: Number.isFinite(copies) ? copies : 1,
      range: at(name),
      env: environment(service.environment),
    };
  });
  const byId = new Map(services.map(service => [service.id, service]));

  const needs: Need[] = [];
  const findings: Finding[] = [];
  const add = (from: string, to: string, range: Range) => {
    if (from === to || needs.some(n => n.from === from && n.to === to)) return;
    const target = byId.get(to);
    if (!target) {
      findings.push({ id: 'unknown-station', from, name: to, range });
      return;
    }
    const shared = byId
      .get(from)!
      .lines.some(line => target.lines.includes(line));
    needs.push({ from, to, range, ...(!shared && { cut: true }) });
    if (!shared) findings.push({ id: 'no-transfer', from, to, range });
  };

  for (const { id, env, lines } of services) {
    const service = dict(raw[id]);
    const depends = isDict(service.depends_on)
      ? Object.keys(service.depends_on)
      : list(service.depends_on).map(text);
    for (const to of depends) add(id, to, at(id, 'depends_on'));
    for (const link of list(service.links))
      add(id, text(link).split(':')[0], at(id, 'links'));
    const host = /^service:(.+)$/.exec(text(service.network_mode))?.[1];
    if (host) add(id, host, at(id, 'network_mode'));

    // Settings count as well, but only for services within reach.
    const settings: [string, string][] = [
      ...env.map(([key, value]): [string, string] => [key, fill(value)]),
      ['', list(service.command).map(text).join(' ')],
    ];
    for (const other of services) {
      if (other.id === id || !other.lines.some(line => lines.includes(line)))
        continue;
      const alias = [other.id, text(dict(raw[other.id]).container_name)];
      if (
        settings.some(([key, value]) =>
          alias.some(name => name && pointsAt(key, value, name))
        )
      )
        add(id, other.id, at(id, 'environment'));
    }
  }

  const open = services.filter(s => s.exits.length && isStore(s.look));
  if (open.length)
    findings.push({
      id: 'open-store',
      users: open.map(s => s.name),
      exits: open.map(s => s.exits[0].label),
      redis: open.some(s => /redis|valkey/.test(s.image)),
      range: open[0].exits[0].range,
    });

  const plain = services.flatMap(s =>
    s.env.flatMap(([key, value], index) =>
      isPlainSecret(key, value) ? [{ s, key, index }] : []
    )
  );
  if (plain.length) {
    const shown = plain.find(p => /PASS/i.test(p.key)) ?? plain[0];
    const isList = Array.isArray(dict(raw[shown.s.id]).environment);
    findings.push({
      id: 'plain-secret',
      users: [...new Set(plain.map(p => p.s.name))],
      key: shown.key,
      range: source.at([
        'services',
        shown.s.id,
        'environment',
        isList ? shown.index : shown.key,
      ]),
    });
  }

  const used = [...new Set(services.flatMap(s => s.lines))];
  const order = [
    ...Object.keys(networks).filter(name => used.includes(name)),
    ...used.filter(name => !(name in networks)),
  ];
  for (const line of order) {
    const on = services.filter(s => s.lines.includes(line));
    if (on.length === 1 && on[0].lines.length === 1 && services.length > 1)
      findings.push({
        id: 'lonely-line',
        station: on[0].name,
        line,
        range: at(on[0].id, 'networks'),
      });
  }

  return {
    format: 'compose',
    stations: services.map(({ env: _env, image: _image, ...s }) => s),
    lines: order.map(id => ({
      id,
      name: text(dict(networks[id]).name) || id,
      ...(id in networks && { range: source.at(['networks', id]) }),
    })),
    needs,
    findings,
  };
};
