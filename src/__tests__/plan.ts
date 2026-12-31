import { readPlan } from '../model/read';
import type { Plan } from '../model/types';

/** `a → b` for every need, `a ⇢ b` for guesses, sorted and easy to read. */
export const ways = (plan: Plan): string[] => {
  const name = new Map(plan.stations.map(s => [s.id, s.name]));
  return plan.needs
    .map(n => `${name.get(n.from)} ${n.guess ? '⇢' : '→'} ${name.get(n.to)}`)
    .sort();
};

/** `name: line, line` for every station. */
export const stops = (plan: Plan): string[] => {
  const line = new Map(plan.lines.map(l => [l.id, l.name]));
  return plan.stations.map(
    s => `${s.name}: ${s.lines.map(id => line.get(id)).join(', ')}`
  );
};

export const exits = (plan: Plan): Record<string, string[]> =>
  Object.fromEntries(
    plan.stations
      .filter(s => s.exits.length)
      .map(s => [s.name, s.exits.map(exit => exit.label)])
  );

export const found = (plan: Plan): string[] => plan.findings.map(f => f.id);

/** Reads a template literal and ignores its common indentation. */
export const read = (text: string): Plan => {
  const lines = text.replace(/^\n/, '').split('\n');
  const indent = Math.min(
    ...lines.filter(l => l.trim()).map(l => /^ */.exec(l)![0].length)
  );
  return readPlan(lines.map(l => l.slice(indent)).join('\n'));
};
