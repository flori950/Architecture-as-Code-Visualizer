import type { Routes, Track } from './routes';

/**
 * A grid position. `at` counts along the reading direction (columns on wide
 * screens, rows on narrow ones), `lane` counts across it.
 */
export interface Spot {
  at: number;
  lane: number;
}

export interface Run {
  track: Track;
  /** From station to station with one spot for every step in between. */
  spots: Spot[];
}

/** Everything has its place on the grid, but no coordinates yet. */
export interface Placed {
  stops: Map<string, Spot>;
  runs: Run[];
  length: number;
  lanes: number;
}

/** Small seeded generator, so the same file always gives the same map. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Groups of stations that tracks connect, biggest first. */
const pieces = (ids: string[], tracks: Track[]): string[][] => {
  const group = new Map(ids.map(id => [id, id]));
  const root = (id: string): string =>
    group.get(id) === id ? id : root(group.get(id)!);
  for (const { from, to } of tracks) group.set(root(to), root(from));
  const parts = new Map<string, string[]>();
  for (const id of ids)
    parts.set(root(id), [...(parts.get(root(id)) ?? []), id]);
  return [...parts.values()].sort((a, b) => b.length - a.length);
};

// ---------------------------------------------------------------- wide screens

interface Node {
  at: number;
  /** Tracks that only pass through have no station. */
  id: string | null;
  lane: number;
}

interface Edge {
  a: number;
  b: number;
  line: string | null;
  weight: number;
}

const CROSSING = 7;

/**
 * Finds a lane for every node so that few tracks bend and fewer cross. Starts
 * from several orders, moves and swaps nodes as long as that helps, and keeps
 * the best result. Runs while somebody types, hence the plain arrays.
 */
const chooseLanes = (
  columns: number[][],
  nodes: Node[],
  edges: Edge[],
  tries: number
): void => {
  const lines = [...new Set(edges.map(e => e.line))];
  const from = Int32Array.from(edges, e => e.a);
  const to = Int32Array.from(edges, e => e.b);
  const line = Int32Array.from(edges, e => lines.indexOf(e.line));
  const weight = Float64Array.from(edges, e => e.weight);
  const channelOf = Int32Array.from(edges, e => nodes[e.a].at);
  const channels: number[][] = columns.map(() => []);
  const touching: number[][] = nodes.map(() => []);
  edges.forEach(({ a, b }, i) => {
    channels[channelOf[i]].push(i);
    touching[a].push(i);
    touching[b].push(i);
  });
  const lane = new Int32Array(nodes.length);

  const single = (e: number): number => {
    const slope = Math.abs(lane[from[e]] - lane[to[e]]);
    return slope && weight[e] * (2 + 1.7 * slope);
  };
  const pair = (e: number, f: number): number => {
    const a = lane[from[e]];
    const b = lane[to[e]];
    const c = lane[from[f]];
    const d = lane[to[f]];
    if ((a - c) * (b - d) < 0) return CROSSING;
    if (line[e] === line[f] || a === b || c === d) return 0;
    const low = Math.max(a < b ? a : b, c < d ? c : d);
    const high = Math.min(a > b ? a : b, c > d ? c : d);
    return low < high ? 1.2 : 0;
  };
  const seen = new Int32Array(edges.length);
  let mark = 0;
  /** Share of the cost that depends on one node, or on two together. */
  const around = (node: number, other: number): number => {
    mark += 1;
    let cost = 0;
    for (let turn = 0; turn < 2; turn += 1) {
      const own = turn ? other : node;
      if (own < 0) break;
      for (const e of touching[own]) {
        if (seen[e] === mark) continue;
        seen[e] = mark;
        cost += single(e);
        for (const f of channels[channelOf[e]])
          if (seen[f] !== mark) cost += pair(e, f);
      }
    }
    return cost;
  };
  const total = (): number => {
    let cost = 0;
    for (const channel of channels)
      for (let i = 0; i < channel.length; i += 1) {
        cost += single(channel[i]);
        for (let j = i + 1; j < channel.length; j += 1)
          cost += pair(channel[i], channel[j]);
      }
    return cost + 3 * (Math.max(...lane) + 1);
  };

  const tallest = Math.max(...columns.map(c => c.length));
  // Big networks get fewer attempts, so that typing stays fluent.
  const effort = Math.round(5000 / (nodes.length * tallest));
  const limit = Math.min(tries, Math.max(3, effort));
  const wide = tallest + 3;
  /** Who is where, -1 for nobody. */
  const grid = new Int32Array(columns.length * wide);
  const rand = random(7);
  let best = Infinity;
  let bestLanes = lane.slice();
  for (let attempt = 0, idle = 0; attempt < limit && idle < 10; attempt += 1) {
    const lanes = tallest + (attempt % 3);
    // Start in reading order, later attempts shuffle it.
    grid.fill(-1);
    columns.forEach((column, at) => {
      const order = [...column];
      if (attempt > 2)
        for (let i = order.length - 1; i > 0; i -= 1) {
          const j = Math.floor(rand() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
      order.forEach((node, i) => {
        lane[node] = i;
        grid[at * wide + i] = node;
      });
    });
    for (let round = 0, better = true; better && round < 20; round += 1) {
      better = false;
      for (let node = 0; node < nodes.length; node += 1) {
        if (!touching[node].length) continue;
        const row = nodes[node].at * wide;
        const own = lane[node];
        let gain = 1e-6;
        let target = own;
        for (let next = 0; next < lanes; next += 1) {
          if (next === own) continue;
          const other = grid[row + next];
          const before = around(node, other);
          lane[node] = next;
          if (other >= 0) lane[other] = own;
          const change = before - around(node, other);
          lane[node] = own;
          if (other >= 0) lane[other] = next;
          if (change > gain) {
            gain = change;
            target = next;
          }
        }
        if (target === own) continue;
        const other = grid[row + target];
        lane[node] = target;
        grid[row + target] = node;
        grid[row + own] = other;
        if (other >= 0) lane[other] = own;
        better = true;
      }
      if (better) continue;
      // Whole lanes may be in the wrong order even if no single move helps.
      let now = total();
      for (let a = 0; a < lanes; a += 1)
        for (let b = a + 1; b < lanes; b += 1) {
          const swap = () => {
            for (let i = 0; i < lane.length; i += 1)
              if (lane[i] === a) lane[i] = b;
              else if (lane[i] === b) lane[i] = a;
          };
          swap();
          const next = total();
          if (next < now - 1e-6) {
            now = next;
            better = true;
          } else swap();
        }
      if (!better) break;
      grid.fill(-1);
      for (let i = 0; i < lane.length; i += 1)
        grid[nodes[i].at * wide + lane[i]] = i;
    }
    // Lanes nobody uses disappear before the result is compared.
    const used = [...new Set(lane)].sort((a, b) => a - b);
    for (let i = 0; i < lane.length; i += 1) lane[i] = used.indexOf(lane[i]);
    const cost = total();
    idle += 1;
    if (cost < best - 1e-6) {
      best = cost;
      bestLanes = lane.slice();
      idle = 0;
    }
  }
  nodes.forEach((node, i) => {
    node.lane = bestLanes[i];
  });
};

const placePiece = (ids: string[], routes: Routes, tries: number): Placed => {
  const inside = new Set(ids);
  const tracks = routes.tracks.filter(t => inside.has(t.from));
  const first = Math.min(...ids.map(id => routes.level.get(id)!));
  const nodes: Node[] = [];
  const columns: number[][] = [];
  const add = (at: number, id: string | null) => {
    (columns[at] ??= []).push(nodes.length);
    nodes.push({ at, id, lane: 0 });
    return nodes.length - 1;
  };
  const stop = new Map(
    ids.map(id => [id, add(routes.level.get(id)! - first, id)])
  );

  // Long tracks get a node in every column they pass, so nothing lies in their
  // way. Tracks of one line that leave the same station share them.
  const passing = new Map<string, number>();
  const edges = new Map<string, Edge>();
  const chains = tracks.map(track => {
    const chain = [stop.get(track.from)!];
    const end = nodes[stop.get(track.to)!].at;
    for (let at = nodes[chain[0]].at + 1; at < end; at += 1) {
      const key = `${track.line}|${track.line === null ? track.to : ''}|${track.from}|${at}`;
      if (!passing.has(key)) passing.set(key, add(at, null));
      chain.push(passing.get(key)!);
    }
    chain.push(stop.get(track.to)!);
    for (let i = 1; i < chain.length; i += 1) {
      const [a, b] = [chain[i - 1], chain[i]];
      const calm = nodes[a].id === null && nodes[b].id === null;
      edges.set(`${a}|${b}|${track.line}`, {
        a,
        b,
        line: track.line,
        weight: track.line === null ? 0.5 : calm ? 2 : 1,
      });
    }
    return chain;
  });
  for (let at = 0; at < columns.length; at += 1) columns[at] ??= [];
  chooseLanes(columns, nodes, [...edges.values()], tries);

  // Of two mirror images take the one that starts at the top.
  const lanes = Math.max(...nodes.map(n => n.lane)) + 1;
  const start = columns[0].map(i => nodes[i].lane);
  const middle = start.reduce((sum, lane) => sum + lane, 0) / start.length;
  if (middle > (lanes - 1) / 2)
    for (const node of nodes) node.lane = lanes - 1 - node.lane;

  return {
    stops: new Map(
      ids.map(id => {
        const { at, lane } = nodes[stop.get(id)!];
        return [id, { at, lane }];
      })
    ),
    runs: tracks.map((track, i) => ({
      track,
      spots: chains[i].map(n => ({ at: nodes[n].at, lane: nodes[n].lane })),
    })),
    length: columns.length,
    lanes,
  };
};

/** Left to right, needs point right. Loose pieces fill the gaps. */
export const placeWide = (
  ids: string[],
  routes: Routes,
  tries = 40
): Placed => {
  const [main, ...rest] = pieces(ids, routes.tracks).map(piece =>
    placePiece(piece, routes, tries)
  );
  const runs = [...main.runs];
  const stops = new Map(main.stops);
  let { length, lanes } = main;
  const isFree = (piece: Placed, at: number, lane: number) => {
    const covers = (l: number) => l >= lane && l < lane + piece.lanes;
    const inside = (a: number) => a >= at - 1 && a <= at + piece.length;
    return (
      ![...stops.values()].some(s => covers(s.lane) && inside(s.at)) &&
      !runs.some(({ spots }) =>
        spots.some((s, i) => {
          if (covers(s.lane) && inside(s.at)) return true;
          const next = spots[i + 1];
          if (!next || !inside(s.at) || !inside(next.at)) return false;
          const [low, high] = [
            Math.min(s.lane, next.lane),
            Math.max(s.lane, next.lane),
          ];
          return low < lane + piece.lanes && high >= lane;
        })
      )
    );
  };
  for (const piece of rest) {
    let spot: Spot | null = null;
    for (let lane = 0; lane <= lanes && !spot; lane += 1)
      for (let at = 0; at + piece.length <= Math.max(length, 1); at += 1)
        if (isFree(piece, at, lane)) {
          spot = { at, lane };
          break;
        }
    const { at, lane } = spot ?? { at: 0, lane: lanes };
    const move = (s: Spot): Spot => ({ at: s.at + at, lane: s.lane + lane });
    for (const [id, s] of piece.stops) stops.set(id, move(s));
    for (const run of piece.runs)
      runs.push({ track: run.track, spots: run.spots.map(move) });
    lanes = Math.max(lanes, lane + piece.lanes);
    length = Math.max(length, at + piece.length);
  }
  return { stops, runs, length, lanes };
};

// -------------------------------------------------------------- narrow screens

/**
 * One station per row, tracks beside them, like the display in a train. Lanes
 * are handed out as in `git log --graph`: a lane waits for one station and is
 * free again once it has arrived.
 */
export const placeTall = (ids: string[], routes: Routes): Placed => {
  const { tracks, level } = routes;
  const order: string[] = [];
  for (const piece of pieces(ids, tracks)) {
    const waiting = new Map(
      piece.map(id => [
        id,
        new Set(tracks.filter(t => t.to === id).map(t => t.from)),
      ])
    );
    let last: string | null = null;
    while (waiting.size) {
      // Stay on the branch we are on, that keeps tracks short.
      const ready = [...waiting.keys()].filter(id => !waiting.get(id)!.size);
      const next = ready.sort((a, b) => {
        const near = (id: string) =>
          tracks.some(t => t.from === last && t.to === id) ? 0 : 1;
        return near(a) - near(b) || level.get(a)! - level.get(b)!;
      })[0];
      waiting.delete(next);
      for (const set of waiting.values()) set.delete(next);
      order.push(next);
      last = next;
    }
  }

  const position = new Map(order.map((id, i) => [id, i]));
  const lanes: ({ to: string; line: string | null } | null)[] = [];
  const stops = new Map<string, Spot>();
  const lane = new Map<Track, number>();
  order.forEach((id, at) => {
    const arriving = lanes.flatMap((l, i) => (l?.to === id ? [i] : []));
    let own = arriving[0] ?? lanes.findIndex(l => l === null);
    if (own < 0) own = lanes.length;
    for (const i of arriving) lanes[i] = null;
    lanes[own] ??= null;
    stops.set(id, { at, lane: own });
    const leaving = tracks
      .filter(t => t.from === id)
      .sort((a, b) => position.get(b.to)! - position.get(a.to)!);
    for (const track of leaving) {
      const { to, line } = track;
      let i = lanes.findIndex(l => l?.to === to && l.line === line);
      // The farthest target stays in this lane, nearer ones branch off.
      if (i < 0) i = lanes[own] === null ? own : lanes.indexOf(null);
      if (i < 0) i = lanes.length;
      lanes[i] = { to, line };
      lane.set(track, i);
    }
  });

  return {
    stops,
    runs: tracks.map(track => {
      const [a, b] = [stops.get(track.from)!, stops.get(track.to)!];
      const between = Array.from({ length: b.at - a.at - 1 }, (_, i) => ({
        at: a.at + 1 + i,
        lane: lane.get(track)!,
      }));
      return { track, spots: [a, ...between, b] };
    }),
    length: order.length,
    lanes: lanes.length,
  };
};
