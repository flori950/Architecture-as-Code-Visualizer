import type { Need } from '../model/types';
import type { Track } from './routes';

/** Tracks a need runs over, as keys of the drawing. */
const wayOf = (
  need: Need,
  tracks: { key: string; track: Track }[]
): string[] => {
  const search = (bothWays: boolean): string[] | null => {
    const seen = new Set([need.from]);
    const queue: { at: string; way: string[] }[] = [{ at: need.from, way: [] }];
    for (let i = 0; i < queue.length; i += 1) {
      const { at, way } = queue[i];
      if (at === need.to) return way;
      for (const { key, track } of tracks) {
        const next =
          track.from === at
            ? track.to
            : bothWays && track.to === at
              ? track.from
              : null;
        if (!next || seen.has(next)) continue;
        seen.add(next);
        queue.push({ at: next, way: [...way, key] });
      }
    }
    return null;
  };
  return search(false) ?? search(true) ?? [];
};

/** All tracks between a failed station and those that need it. */
export const disturbed = (
  needs: Need[],
  tracks: { key: string; track: Track }[],
  down: ReadonlySet<string>
): Set<string> =>
  new Set(
    needs
      .filter(need => down.has(need.from) && down.has(need.to))
      .flatMap(need => wayOf(need, tracks))
  );
