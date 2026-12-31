import type { Look, Plan } from './model/types';

/** Words that mean something else to Mermaid when used as an id. */
const RESERVED =
  /^(call|class|classdef|click|default|direction|end|flowchart|graph|href|internet|linkstyle|style|subgraph)$/i;

/** Mermaid writes special characters as `#` and their number. */
const quoted = (parts: string[]): string =>
  `"${parts
    .filter(Boolean)
    .map(part => part.replace(/["#&<>`]/g, c => `#${c.charCodeAt(0)};`))
    .join('<br/>')}"`;

const shape = (look: Look, label: string): string =>
  look === 'db' || look === 'cache' || look === 'files'
    ? `[(${label})]`
    : look === 'queue'
      ? `[[${label}]]`
      : `[${label}]`;

/**
 * The plan as a Mermaid flowchart. A station on one line stands in the box of
 * that line. Boxes cannot overlap, so a station on several lines stands
 * outside and names them.
 */
export const mermaidOf = (
  plan: Plan,
  detail: (station: Plan['stations'][number]) => string
): string => {
  const used = new Set<string>();
  const idFor = (name: string): string => {
    let id = name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (!id || /^\d/.test(id) || RESERVED.test(id)) id = `n_${id}`;
    let free = id;
    for (let i = 2; used.has(free); i += 1) free = `${id}_${i}`;
    used.add(free);
    return free;
  };
  const ids = new Map(plan.stations.map(s => [s.id, idFor(s.name)]));
  const node = (s: Plan['stations'][number], lines: string) =>
    ids.get(s.id) + shape(s.look, quoted([s.name, detail(s), lines]));

  const out = ['flowchart LR'];
  if (plan.stations.some(s => s.exits.length))
    out.push('  internet(("Internet"))');
  for (const line of plan.lines) {
    const own = plan.stations.filter(
      s => s.lines.length === 1 && s.lines[0] === line.id
    );
    if (!own.length) continue;
    out.push(`  subgraph ${idFor(`net_${line.name}`)}[${quoted([line.name])}]`);
    for (const s of own) out.push(`    ${node(s, '')}`);
    out.push('  end');
  }
  const names = new Map(plan.lines.map(line => [line.id, line.name]));
  for (const s of plan.stations)
    if (s.lines.length > 1)
      out.push(`  ${node(s, s.lines.map(id => names.get(id)).join(' + '))}`);

  for (const s of plan.stations) {
    if (!s.exits.length) continue;
    const label = s.exits
      .map(exit => exit.label)
      .filter(text => text !== '@public')
      .join(', ');
    out.push(
      `  internet -->${label && `|${quoted([label])}|`} ${ids.get(s.id)}`
    );
  }
  for (const { from, to, guess } of plan.needs)
    out.push(`  ${ids.get(from)} ${guess ? '-.->' : '-->'} ${ids.get(to)}`);
  return `${out.join('\n')}\n`;
};
