import type { Plan } from './types';

/**
 * Which stations fail when `closed` ones do? Follows the needs backwards.
 * A station that is only reached through a guess is marked as one.
 */
export const outage = (
  plan: Pick<Plan, 'needs'>,
  closed: ReadonlySet<string>
): Map<string, { guess: boolean }> => {
  const hit = new Map<string, { guess: boolean }>();
  const spread = (withGuesses: boolean) => {
    const queue = [...closed, ...hit.keys()];
    for (let i = 0; i < queue.length; i += 1) {
      for (const need of plan.needs) {
        if (need.to !== queue[i] || (need.guess && !withGuesses)) continue;
        if (closed.has(need.from) || hit.has(need.from)) continue;
        hit.set(need.from, { guess: withGuesses });
        queue.push(need.from);
      }
    }
  };
  spread(false);
  spread(true);
  return hit;
};

/** Every station with the number of others its failure takes down. */
export const ranking = (plan: Plan): { id: string; count: number }[] =>
  plan.stations
    .map(({ id }) => ({ id, count: outage(plan, new Set([id])).size }))
    .sort((a, b) => b.count - a.count);
