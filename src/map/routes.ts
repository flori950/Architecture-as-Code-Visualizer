import type { Plan, Station } from '../model/types';

/**
 * A piece of track from one station to the next. `line` is the network it
 * runs on, or null for a footpath between stations that share none.
 */
export interface Track {
  line: string | null;
  from: string;
  to: string;
  /** The footpath is closed: the need cannot be met at all. */
  cut?: boolean;
}

export interface Routes {
  tracks: Track[];
  /** Column of every station if nothing else mattered: needs point right. */
  level: Map<string, number>;
}

/** Order for stations without needs: entrance first, storage last. */
const RANK: Record<Station['look'], number> = {
  web: 0,
  app: 1,
  job: 2,
  watch: 3,
  queue: 4,
  cache: 5,
  db: 6,
  files: 7,
};

/** Small directed graph with exactly the questions the layout asks. */
class Graph {
  readonly next = new Map<string, Set<string>>();

  add(from: string, to: string): void {
    this.next.set(from, (this.next.get(from) ?? new Set()).add(to));
  }

  remove(from: string, to: string): void {
    this.next.get(from)?.delete(to);
  }

  reaches(from: string, to: string): boolean {
    const seen = new Set([from]);
    const queue = [from];
    for (let i = 0; i < queue.length; i += 1)
      for (const step of this.next.get(queue[i]) ?? []) {
        if (step === to) return true;
        if (!seen.has(step)) queue.push(step);
        seen.add(step);
      }
    return false;
  }
}

/** Longest way from the left edge, pulled right where that shortens tracks. */
const levels = (ids: string[], graph: Graph, anchored: Set<string>) => {
  const level = new Map(ids.map(id => [id, 0]));
  const before = new Map<string, string[]>();
  for (const [from, targets] of graph.next)
    for (const to of targets) before.set(to, [...(before.get(to) ?? []), from]);
  // Without loops, one pass per station is always enough.
  for (let round = 0, moved = true; moved && round <= ids.length; round += 1) {
    moved = false;
    for (const [from, targets] of graph.next)
      for (const to of targets)
        if (level.get(to)! <= level.get(from)!) {
          level.set(to, level.get(from)! + 1);
          moved = true;
        }
  }
  // A worker nobody calls belongs next to what it uses, not at the far left.
  const right = [...ids].sort((a, b) => level.get(b)! - level.get(a)!);
  for (const id of right) {
    const targets = [...(graph.next.get(id) ?? [])];
    if (!targets.length || anchored.has(id)) continue;
    const latest = Math.min(...targets.map(t => level.get(t)!)) - 1;
    const inbound = before.get(id)?.length ?? 0;
    if (inbound < targets.length) level.set(id, latest);
  }
  return level;
};

/**
 * Turns needs into tracks. Every line becomes one connected network of
 * tracks: needs that another way already covers get no track of their own, and
 * stations without needs are appended to the end of their line.
 */
export const routes = (plan: Plan, extra: Track[] = []): Routes => {
  const ids = plan.stations.map(s => s.id);
  const station = new Map(plan.stations.map(s => [s.id, s]));
  const size = new Map(
    plan.lines.map(({ id }) => [
      id,
      plan.stations.filter(s => s.lines.includes(id)).length,
    ])
  );
  const graph = new Graph();
  const tracks: Track[] = [];

  const lay = (track: Track) => {
    // Needs can form a loop, tracks must not: turn the closing piece around.
    const back = graph.reaches(track.to, track.from);
    const [from, to] = back ? [track.to, track.from] : [track.from, track.to];
    if (
      tracks.some(t => t.line === track.line && t.from === from && t.to === to)
    )
      return;
    graph.add(from, to);
    tracks.push({ ...track, from, to });
  };

  for (const need of plan.needs) {
    const [a, b] = [station.get(need.from)!, station.get(need.to)!];
    const shared = a.lines
      .filter(line => b.lines.includes(line))
      .sort((x, y) => size.get(x)! - size.get(y)!);
    lay({
      line: need.cut ? null : (shared[0] ?? null),
      from: a.id,
      to: b.id,
      ...(need.cut && { cut: true }),
    });
  }
  for (const track of extra) lay(track);

  // Drop every track that a chain of others on the same line replaces.
  for (const track of [...tracks]) {
    const others = new Graph();
    for (const t of tracks)
      if (t !== track && (track.line === null || t.line === track.line))
        others.add(t.from, t.to);
    if (track.cut || !others.reaches(track.from, track.to)) continue;
    tracks.splice(tracks.indexOf(track), 1);
    if (!tracks.some(t => t.from === track.from && t.to === track.to))
      graph.remove(track.from, track.to);
  }

  // Join what is left of a line into one piece.
  const anchored = new Set(
    plan.stations.filter(s => s.exits.length).map(s => s.id)
  );
  for (const { id: line } of plan.lines) {
    const level = levels(ids, graph, anchored);
    const members = plan.stations
      .filter(s => s.lines.includes(line))
      .sort(
        (a, b) =>
          level.get(a.id)! - level.get(b.id)! || RANK[a.look] - RANK[b.look]
      );
    const group = new Map(members.map(s => [s.id, s.id]));
    const root = (id: string): string =>
      group.get(id) === id ? id : root(group.get(id)!);
    for (const t of tracks)
      if (t.line === line) group.set(root(t.to), root(t.from));
    const parts = [...new Set(members.map(s => root(s.id)))].map(r =>
      members.filter(s => root(s.id) === r)
    );
    parts.sort(
      (a, b) => b.length - a.length || RANK[a[0].look] - RANK[b[0].look]
    );
    let main = parts[0];
    const open = (part: Station[]) =>
      part.filter(s => !tracks.some(t => t.line === line && t.from === s.id));
    for (const part of parts.slice(1)) {
      // Two lines side by side are easier to follow than a detour.
      const has = (side: Station[], id: string) => side.some(s => s.id === id);
      const beside = tracks.find(
        t =>
          t.line !== null &&
          ((has(main, t.from) && has(part, t.to)) ||
            (has(part, t.from) && has(main, t.to)))
      );
      if (beside) {
        lay({ line, from: beside.from, to: beside.to });
        main = [...main, ...part];
        continue;
      }
      // An entrance goes in front, everything else behind the shortest branch.
      const front =
        RANK[part[0].look] < RANK[main[0].look] ||
        (anchored.has(part[0].id) && !anchored.has(main[0].id));
      const now = levels(ids, graph, anchored);
      const byLevel = (a: Station, b: Station) =>
        now.get(a.id)! - now.get(b.id)!;
      const [left, right] = front ? [part, main] : [main, part];
      const end = open(left).sort(byLevel)[0];
      const start = [...right].sort(byLevel)[0];
      lay({ line, from: end.id, to: start.id });
      main = [...left, ...right];
    }
  }
  return { tracks, level: levels(ids, graph, anchored) };
};
