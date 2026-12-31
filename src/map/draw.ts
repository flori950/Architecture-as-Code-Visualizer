import type { Plan } from '../model/types';
import { fit, shorten, textWidth } from './metrics';
import { placeTall, placeWide, type Placed, type Run } from './place';
import { routes, type Track } from './routes';

/** What the map writes next to a station, already translated. */
export interface Label {
  name: string;
  detail: string;
  /** Text on the exit sign, empty without a way in from outside. */
  exit: string;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DrawnStop {
  id: string;
  x: number;
  y: number;
  /** The white marker, stretched over all lines that stop here. */
  marker: Box & { radius: number };
  label: Label;
  /** Baselines of name and detail, start or middle aligned. */
  text: { x: number; name: number; detail: number; anchor: 'start' | 'middle' };
  exit: (Box & { stem: string }) | null;
  /** Everything that reacts to a click. */
  hit: Box;
}

export interface DrawnTrack {
  key: string;
  track: Track;
  d: string;
}

export interface Sign extends Box {
  line: string;
  name: string;
}

export interface Drawing {
  mode: 'wide' | 'tall';
  width: number;
  height: number;
  /** Thickness of a track; all other sizes follow from it. */
  stroke: number;
  size: { name: number; detail: number; exit: number; sign: number };
  tracks: DrawnTrack[];
  /** Way of the little train on each line, from one end to the other. */
  trains: { line: string; d: string; length: number; over: string[] }[];
  stops: DrawnStop[];
  signs: Sign[];
}

type Point = [x: number, y: number];

/** Below this width the map runs from top to bottom. */
const NARROW = 700;
const MAX_NAME = 24;
const MAX_DETAIL = 30;
const MAX_EXIT = 30;

/** Joins points with round corners. */
const path = (points: Point[], radius: number): string => {
  const p = points.filter(
    (q, i) =>
      !i || Math.hypot(q[0] - points[i - 1][0], q[1] - points[i - 1][1]) > 0.4
  );
  const f = (n: number) => String(Math.round(n * 10) / 10);
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 1; i < p.length - 1; i += 1) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
    const [ab, bc] = [
      Math.hypot(b[0] - a[0], b[1] - a[1]),
      Math.hypot(c[0] - b[0], c[1] - b[1]),
    ];
    const r = Math.min(radius, ab / 2, bc / 2);
    d += `L${f(b[0] + ((a[0] - b[0]) / ab) * r)} ${f(b[1] + ((a[1] - b[1]) / ab) * r)}`;
    d += `Q${f(b[0])} ${f(b[1])} ${f(b[0] + ((c[0] - b[0]) / bc) * r)} ${f(b[1] + ((c[1] - b[1]) / bc) * r)}`;
  }
  const end = p.at(-1)!;
  return p.length > 1 ? `${d}L${f(end[0])} ${f(end[1])}` : d;
};

/**
 * From (u1, v1) to (u2, v2): along the reading direction, across around
 * `centre`, and on. `cut` is the size of the 45 degree corners; when they
 * meet, the way across is one straight diagonal.
 */
const bend = (
  [u1, v1]: Point,
  [u2, v2]: Point,
  centre: number,
  cut: number
): Point[] => {
  const across = v2 - v1;
  if (Math.abs(across) < 0.4)
    return [
      [u1, v1],
      [u2, v2],
    ];
  const sign = Math.sign(across);
  const k = Math.min(cut, Math.abs(across) / 2);
  return [
    [u1, v1],
    [centre - k, v1],
    [centre, v1 + sign * k],
    [centre, v2 - sign * k],
    [centre + k, v2],
    [u2, v2],
  ];
};

/**
 * Lines that share a station run side by side. Each line keeps its place for
 * as long as it stays in a lane, so it never wobbles between two stations.
 */
const placesOf = (plan: Plan, placed: Placed) => {
  const spot = (id: string) => placed.stops.get(id)!;
  const key = (id: string, line: string) => `${line}|${id}`;
  const group = new Map<string, string>();
  for (const s of plan.stations)
    for (const line of s.lines) group.set(key(s.id, line), key(s.id, line));
  const root = (k: string): string =>
    group.get(k) === k ? k : root(group.get(k)!);
  for (const { track, spots } of placed.runs)
    if (track.line !== null && spots.every(s => s.lane === spots[0].lane))
      group.set(
        root(key(track.to, track.line)),
        root(key(track.from, track.line))
      );

  // Where does a line go from here: up (-1), straight on (0) or down (1)?
  const heading = (id: string, line: string) => {
    const own = spot(id).lane;
    const steps = placed.runs.flatMap(({ track, spots }) =>
      track.line !== line
        ? []
        : track.from === id
          ? [spots[1].lane - own]
          : track.to === id
            ? [spots.at(-2)!.lane - own]
            : []
    );
    return steps.reduce((sum, step) => sum + step, 0) / (steps.length || 1);
  };

  const slot = new Map<string, number>();
  const ordered = plan.stations
    .filter(s => s.lines.length > 1)
    .sort((a, b) => spot(a.id).at - spot(b.id).at);
  for (const { id, lines } of ordered) {
    const isKnown = (line: string) => slot.has(root(key(id, line)));
    const fresh = [...lines].sort(
      (a, b) =>
        Number(isKnown(b)) - Number(isKnown(a)) ||
        Math.abs(heading(id, a)) - Math.abs(heading(id, b))
    );
    const taken: number[] = [];
    for (const line of fresh) {
      const k = root(key(id, line));
      const known = slot.get(k);
      if (known !== undefined && !taken.includes(known)) {
        taken.push(known);
        continue;
      }
      // Whoever turns off farthest gets the outermost place on that side.
      const side = Math.sign(heading(id, line));
      const order = side
        ? [0, 1, 2, 3, 4, -1, -2, -3, -4].map(n => n * side)
        : [0, 1, -1, 2, -2, 3, -3, 4, -4];
      const free = order.find(n => !taken.includes(n)) ?? taken.length;
      // Another stretch of the line already has a place: change it only here.
      slot.set(known === undefined ? k : key(id, line), free);
      taken.push(free);
    }
  }
  // From here on every stretch without a turn is one piece with one place.
  const place = new Map<string, number>();
  const piece = new Map<string, string[]>();
  for (const { id, lines } of plan.stations)
    for (const line of lines) {
      const own = key(id, line);
      const k = slot.has(own) ? own : root(own);
      piece.set(own, piece.get(k) ?? []);
      piece.set(k, piece.get(own)!);
      piece.get(own)!.push(own);
      place.set(own, slot.get(k) ?? 0);
    }
  swapSides(plan, placed, place, piece, key);
  const lines = new Map(plan.stations.map(s => [s.id, s.lines]));
  return (id: string, line: string | null): number => {
    if (line !== null) return place.get(key(id, line)) ?? 0;
    const all = lines.get(id)!.map(l => place.get(key(id, l))!);
    return (Math.min(...all) + Math.max(...all)) / 2;
  };
};

/**
 * Exchanges the places of two lines wherever they would have to cross: because
 * the left one turns right, or because they arrive in another order than they
 * left.
 */
const swapSides = (
  plan: Plan,
  placed: Placed,
  place: Map<string, number>,
  piece: Map<string, string[]>,
  key: (id: string, line: string) => string
): void => {
  interface Way {
    line: string;
    /** Lane of the next stop or bend. */
    lane: number;
    /** The station at the other end. */
    to: string;
  }
  // All ways that leave a station on the same side, before or behind it.
  const sides: { id: string; ways: Way[] }[] = [];
  for (const { id, lines } of plan.stations) {
    if (lines.length < 2) continue;
    const ways: [Way[], Way[]] = [[], []];
    for (const { track, spots } of placed.runs) {
      const { line, from, to } = track;
      if (line === null) continue;
      if (from === id) ways[1].push({ line, lane: spots[1].lane, to });
      if (to === id) ways[0].push({ line, lane: spots.at(-2)!.lane, to: from });
    }
    sides.push({ id, ways: ways[0] }, { id, ways: ways[1] });
  }
  const crossings = (): number => {
    let sum = 0;
    for (const { id, ways } of sides)
      for (const [i, a] of ways.entries())
        for (const b of ways.slice(i + 1)) {
          if (a.line === b.line) continue;
          const here =
            place.get(key(id, a.line))! - place.get(key(id, b.line))!;
          const there =
            a.lane === b.lane && a.to === b.to
              ? place.get(key(a.to, a.line))! - place.get(key(b.to, b.line))!
              : a.lane - b.lane;
          if (here * there < 0) sum += 1;
        }
    return sum;
  };
  const shared = plan.stations.filter(s => s.lines.length > 1);
  const isFree = () =>
    shared.every(
      ({ id, lines }) =>
        new Set(lines.map(line => place.get(key(id, line)))).size ===
        lines.length
    );

  let best = crossings();
  for (let round = 0; best && round < 3; round += 1)
    for (const { id, lines } of shared)
      for (const [i, first] of lines.entries())
        for (const second of lines.slice(i + 1)) {
          const [a, b] = [
            piece.get(key(id, first))!,
            piece.get(key(id, second))!,
          ];
          const [x, y] = [place.get(a[0])!, place.get(b[0])!];
          const set = (left: number, right: number) => {
            for (const k of a) place.set(k, left);
            for (const k of b) place.set(k, right);
          };
          set(y, x);
          const now = isFree() ? crossings() : Infinity;
          if (now < best) best = now;
          else set(x, y);
        }
};

/** The same for all sizes, so once per placement is enough. */
const sides = new WeakMap<Placed, ReturnType<typeof placesOf>>();
const sideBySide = (plan: Plan, placed: Placed) => {
  const known = sides.get(placed) ?? placesOf(plan, placed);
  sides.set(placed, known);
  return known;
};

/** Longest way along a line, for the train. */
const longestWay = (line: string, runs: Run[]): Run[] => {
  const own = runs.filter(r => r.track.line === line);
  const best = new Map<string, Run[]>();
  const from = (id: string): Run[] => {
    const known = best.get(id);
    if (known) return known;
    best.set(id, []);
    let way: Run[] = [];
    for (const run of own)
      if (run.track.from === id) {
        const rest = [run, ...from(run.track.to)];
        if (rest.length > way.length) way = rest;
      }
    best.set(id, way);
    return way;
  };
  return own
    .map(r => from(r.track.from))
    .reduce<Run[]>((a, b) => (b.length > a.length ? b : a), []);
};

const keyOf = ({ line, from, to }: Track) => `${line}|${from}|${to}`;

interface Geometry {
  mode: 'wide' | 'tall';
  /** Position of a grid spot, without the shift for lines side by side. */
  u: (at: number) => number;
  v: (lane: number) => number;
  /** Free space for changing from one lane to another after step `at`. */
  gap: (at: number, move: Move) => Gap;
  /** Largest corner that does not touch the label next to it. */
  cut: number;
  stroke: number;
}

interface Gap {
  /** Where a single diagonal may start and end. */
  slant: Point;
  /** Limits for the middle of a track that runs straight across. */
  steep: Point;
  /** Limits for its rounded corners, right next to the stations. */
  corner: Point;
}

/** A track changes lanes. Slots tell lines apart that share a lane. */
interface Move {
  from: number;
  to: number;
  fromSlot: number;
  toSlot: number;
}

/** All lane changes of one line between one step and the next. */
interface Trunk {
  at: number;
  line: string | null;
  moves: Move[];
}

const trunkOf = (track: Track, at: number) =>
  // Footpaths lead from one door to another, they never merge.
  track.line === null
    ? `${at}|${track.from}|${track.to}`
    : `${at}|${track.line}`;

type Slots = ReturnType<typeof sideBySide>;

/** Between stations a track stays level with the one it left or reaches. */
const slotAt = (slots: Slots, { track, spots }: Run, i: number): number => {
  const same = (some: Run['spots']) =>
    some.every(s => s.lane === spots[i].lane);
  if (i === spots.length - 1) return slots(track.to, track.line);
  if (same(spots.slice(0, i))) return slots(track.from, track.line);
  return same(spots.slice(i)) ? slots(track.to, track.line) : 0;
};

const trunksOf = (runs: Run[], slots: Slots) => {
  const trunks = new Map<string, Trunk>();
  for (const run of runs)
    for (let i = 1; i < run.spots.length; i += 1) {
      const [a, b] = [run.spots[i - 1], run.spots[i]];
      const move = {
        from: a.lane,
        to: b.lane,
        fromSlot: slotAt(slots, run, i - 1),
        toSlot: slotAt(slots, run, i),
      };
      if (a.lane === b.lane && move.fromSlot === move.toSlot) continue;
      const key = trunkOf(run.track, a.at);
      const trunk = trunks.get(key) ?? {
        at: a.at,
        line: run.track.line,
        moves: [],
      };
      trunk.moves.push(move);
      trunks.set(key, trunk);
    }
  return trunks;
};

/** Height of both ends, lines that share a lane lie next to each other. */
const heights = (m: Move): Point => [
  m.from + m.fromSlot / 10,
  m.to + m.toSlot / 10,
];

/** How bad it is when trunk `a` runs left of trunk `b`. */
const tangle = (a: Trunk, b: Trunk): number => {
  const inside = (height: number, [from, to]: Point) =>
    height > Math.min(from, to) && height < Math.max(from, to) ? 1 : 0;
  let cost = 0;
  for (const m of a.moves.map(heights))
    for (const n of b.moves.map(heights))
      cost += inside(n[0], m) + inside(m[1], n) + (m[1] === n[0] ? 3 : 0);
  return cost;
};

const meet = (a: Trunk, b: Trunk): boolean => {
  const span = ({ moves }: Trunk) => {
    const lanes = moves.flatMap(m => [m.from, m.to]);
    return [Math.min(...lanes), Math.max(...lanes)];
  };
  const [[a1, a2], [b1, b2]] = [span(a), span(b)];
  return a1 <= b2 && b1 <= a2;
};

/** Trunks of one gap from left to right, with as few crossings as possible. */
const inOrder = (trunks: Trunk[]): Trunk[] => {
  const order = [...trunks];
  for (let round = 0; round < order.length; round += 1)
    for (let i = 1; i < order.length; i += 1)
      if (tangle(order[i], order[i - 1]) < tangle(order[i - 1], order[i]))
        [order[i - 1], order[i]] = [order[i], order[i - 1]];
  return order;
};

const drawTracks = (plan: Plan, placed: Placed, g: Geometry) => {
  const slot = sideBySide(plan, placed);
  const step = g.stroke + 3;
  const swap = ([u, v]: Point): Point => (g.mode === 'wide' ? [u, v] : [v, u]);

  const level = (run: Run, i: number) =>
    g.v(run.spots[i].lane) + slotAt(slot, run, i) * step;
  const trunks = trunksOf(placed.runs, slot);
  const shape = new Map<Trunk, { centre: number; cut: number }>();
  for (const at of new Set([...trunks.values()].map(trunk => trunk.at))) {
    const order = inOrder(
      [...trunks.values()].filter(trunk => trunk.at === at)
    );
    for (const trunk of order) {
      const gaps = trunk.moves.map(m => g.gap(at, m));
      const common = (kind: keyof Gap): Point => [
        Math.max(...gaps.map(gap => gap[kind][0])),
        Math.min(...gaps.map(gap => gap[kind][1])),
      ];
      const sizes = trunk.moves.map(m =>
        Math.abs(g.v(m.to) - g.v(m.from) + (m.toSlot - m.fromSlot) * step)
      );
      const largest = Math.max(...sizes);
      const near = order.filter(other => meet(other, trunk));
      const beam = trunk.line === null ? 10 : g.stroke + 5;
      const shift = (near.indexOf(trunk) - (near.length - 1) / 2) * beam;
      const middle = ([from, to]: Point, half: number) => {
        const free = Math.max(0, (to - from) / 2 - half);
        return (from + to) / 2 + Math.max(-free, Math.min(free, shift));
      };
      // One diagonal if all of them fit, otherwise the same corners for all.
      const slant = common('slant');
      if (largest <= slant[1] - slant[0] - (near.length - 1) * beam) {
        shape.set(trunk, { centre: middle(slant, largest / 2), cut: Infinity });
        continue;
      }
      const centre = middle(common('steep'), 0);
      const [left, right] = common('corner');
      const cut = Math.min(
        g.cut,
        Math.min(...sizes) / 2,
        Math.max(4, centre - left),
        Math.max(4, right - centre)
      );
      shape.set(trunk, { centre, cut });
    }
  }

  const pointsOf = (run: Run): Point[] => {
    const points: Point[] = [];
    run.spots.forEach((spot, i) => {
      if (!i) return;
      const before = run.spots[i - 1];
      const trunk = trunks.get(trunkOf(run.track, before.at));
      const { centre, cut } = (trunk && shape.get(trunk)) ?? {
        centre: 0,
        cut: 0,
      };
      const piece = bend(
        [g.u(before.at), level(run, i - 1)],
        [g.u(spot.at), level(run, i)],
        centre,
        cut
      );
      points.push(...(points.length ? piece.slice(1) : piece));
    });
    return points;
  };

  const tracks = placed.runs.map((run): DrawnTrack & { points: Point[] } => {
    const points = pointsOf(run).map(swap);
    return {
      key: keyOf(run.track),
      track: run.track,
      points,
      d: path(points, g.stroke * 1.5),
    };
  });
  const trains = plan.lines.flatMap(({ id }) => {
    const way = longestWay(id, placed.runs);
    if (!way.length) return [];
    const points = way.flatMap((run, i) =>
      pointsOf(run)
        .map(swap)
        .slice(i ? 1 : 0)
    );
    let length = 0;
    for (let i = 1; i < points.length; i += 1)
      length += Math.hypot(
        points[i][0] - points[i - 1][0],
        points[i][1] - points[i - 1][1]
      );
    return [
      {
        line: id,
        d: path(points, g.stroke * 1.5),
        length,
        over: way.map(run => keyOf(run.track)),
      },
    ];
  });
  return { tracks, trains, slot, step };
};

// ---------------------------------------------------------------- wide screens

const EXIT = 15;

/** Middle of the longest straight stretch where a sign covers nothing else. */
const freePiece = (
  line: string,
  tracks: { track: Track; points: Point[] }[],
  width: number,
  height: number,
  columns: number[],
  r: number
): Point | null => {
  const flat = (a: Point, b: Point) => Math.abs(a[1] - b[1]) < 0.5;
  const straight: [Point, Point][] = [];
  for (const { track, points } of tracks) {
    if (track.line !== line) continue;
    for (let i = 1; i < points.length; i += 1) {
      const [a, b] = [points[i - 1], points[i]];
      const last = straight.at(-1);
      if (!flat(a, b)) continue;
      if (last && last[1][0] === a[0] && flat(last[1], a)) last[1] = b;
      else straight.push([a, b]);
    }
  }
  let best: { at: Point; length: number } | null = null;
  for (const [a, b] of straight) {
    const length = b[0] - a[0];
    if (length < width + 2 * r + 8 || length <= (best?.length ?? 0)) continue;
    const middle = (a[0] + b[0]) / 2;
    const steps = Array.from({ length: 21 }, (_, i) => i - 10)
      .sort((x, y) => Math.abs(x) - Math.abs(y))
      .map(i => middle + (i / 20) * (length - width - 2 * r - 8));
    const x = steps.find(
      centre =>
        !columns.some(
          c => c > a[0] && c < b[0] && Math.abs(c - centre) < width / 2 + r
        ) &&
        !tracks.some(({ points }) =>
          points.some((q, i) => {
            const p = points[i - 1];
            if (!p || (flat(p, q) && Math.abs(q[1] - a[1]) < 0.5)) return false;
            return (
              Math.max(p[0], q[0]) > centre - width / 2 - r &&
              Math.min(p[0], q[0]) < centre + width / 2 + r &&
              Math.max(p[1], q[1]) > a[1] - height / 2 - r / 2 &&
              Math.min(p[1], q[1]) < a[1] + height / 2 + r / 2
            );
          })
        )
    );
    if (x !== undefined) best = { at: [x, a[1]], length };
  }
  return best?.at ?? null;
};

const wide = (
  plan: Plan,
  placed: Placed,
  labels: Map<string, Label>,
  width: number,
  size: number,
  /** Without details there is room for more stations side by side. */
  details: boolean
): Drawing | null => {
  const stroke = Math.max(10, Math.min(18, size * 0.46));
  const r = stroke * 0.95;
  const detail = Math.max(13.5, size * 0.42);
  const sign = Math.max(15, size * 0.66);
  const lead = Math.max(17, size * 0.56);
  const margin = 14;
  const lastColumn = placed.length - 1;

  // ---- Space a station takes above and below its track, half the width
  const slots = sideBySide(plan, placed);
  const spots = plan.stations.map(({ id, lines }) => {
    const label = labels.get(id)!;
    const own = lines.map(line => slots(id, line));
    return {
      ...placed.stops.get(id)!,
      top: Math.min(...own),
      bottom: Math.max(...own),
      above: label.exit ? textWidth(label.exit, EXIT, 'bold') / 2 + 14 : r + 4,
      below:
        5 +
        Math.max(
          textWidth(label.name, size, 'name') / 2,
          textWidth(details ? label.detail : 'disrupted', detail, 'text') / 2
        ),
    };
  });
  // A diagonal may start a little above the label.
  const relief = Math.max(0, r + size * 0.26 - stroke * 0.7 - 4);
  const minimum = r + stroke * 0.6;
  /** What a track must keep clear of when it changes lanes next to a stop. */
  const beside = (s: (typeof spots)[number], moves: Move[]) =>
    Math.max(
      ...moves.map(({ from, to, fromSlot, toSlot }) => {
        const [low, high] = [Math.min(from, to), Math.max(from, to)];
        if (s.lane < low || s.lane > high) return 0;
        const both = Math.max(s.above, s.below);
        if (low === high || (s.lane !== low && s.lane !== high)) return both;
        // It leaves its own lane downwards past the label, and so on.
        const start = s.lane === from;
        const level = start ? fromSlot : toSlot;
        if (start === to > from) return level < s.top - 1 ? both : s.below;
        return level > s.bottom ? both : s.above;
      })
    );

  // ---- Which end of a line is free for its sign?
  const crosses = (gap: number, lane: number) =>
    placed.runs.some(run =>
      run.spots.some((s, i) => {
        const next = run.spots[i + 1];
        return (
          next &&
          s.at === gap &&
          Math.min(s.lane, next.lane) <= lane &&
          Math.max(s.lane, next.lane) >= lane
        );
      })
    );
  const occupied = (at: number, lane: number) =>
    placed.runs.some(run =>
      run.spots.some(s => s.at === at && s.lane === lane)
    ) || spots.some(s => s.at === at && s.lane === lane);
  const taken = new Set<string>();
  const ends = plan.lines.map(({ id: line, name }) => {
    const members = plan.stations
      .filter(s => s.lines.includes(line))
      .sort((a, b) => placed.stops.get(a.id)!.at - placed.stops.get(b.id)!.at);
    const free = (id: string, side: -1 | 1) => {
      const { at, lane } = placed.stops.get(id)!;
      return (
        !taken.has(`${at}|${lane}|${side}`) &&
        !crosses(side < 0 ? at - 1 : at, lane) &&
        (at + side < 0 || at + side > lastColumn || !occupied(at + side, lane))
      );
    };
    const left = members.find(s => free(s.id, -1));
    const right = [...members].reverse().find(s => free(s.id, 1));
    // The outer edge first, there is always room for it.
    const [end, side] =
      left && placed.stops.get(left.id)!.at === 0
        ? ([left, -1] as const)
        : right
          ? ([right, 1] as const)
          : ([left, -1] as const);
    const stop = end && placed.stops.get(end.id)!;
    if (stop) taken.add(`${stop.at}|${stop.lane}|${side}`);
    const text = shorten(name, MAX_NAME);
    return {
      line,
      name: text,
      id: end?.id,
      stop,
      side,
      width: textWidth(text, sign, 'bold') + sign * 1.1,
    };
  });
  const tail = Math.max(34, size * 1.45);
  const pad = (side: -1 | 1, column: number) =>
    margin +
    Math.max(
      ...spots
        .filter(s => s.at === column)
        .map(s => Math.max(s.above, s.below)),
      ...ends
        .filter(e => e.side === side && e.stop?.at === column)
        .map(e => tail + e.width)
    );
  const [padLeft, padRight] = [pad(-1, 0), pad(1, lastColumn)];

  // ---- Columns: every pair keeps its distance, as even as possible
  const apart: [from: number, to: number, distance: number][] = [];
  for (let at = 0; at < lastColumn; at += 1) apart.push([at, at + 1, 4 * r]);
  for (const s of spots)
    for (const t of spots)
      if (s.lane === t.lane && s.at < t.at)
        apart.push([
          s.at,
          t.at,
          14 + Math.max(s.below + t.below, s.above + t.above),
        ]);
  const trunks = [...trunksOf(placed.runs, slots).values()];
  for (const trunk of trunks) {
    const others = trunks.filter(
      other => other.at === trunk.at && meet(other, trunk)
    ).length;
    const room = stroke + 8 + (others - 1) * (stroke + 5);
    const clear = spots
      .map(s => ({ at: s.at, half: beside(s, trunk.moves) }))
      .filter(s => s.half);
    const before = clear.filter(s => s.at <= trunk.at);
    const after = clear.filter(s => s.at > trunk.at);
    for (const s of before)
      for (const next of after)
        apart.push([s.at, next.at, s.half + room + next.half]);
    // Corners need space beside the marker, whatever else is there.
    const corner = minimum + 12;
    for (const s of before)
      apart.push([s.at, trunk.at + 1, s.half + room + corner]);
    for (const s of after) apart.push([trunk.at, s.at, corner + room + s.half]);
    apart.push([trunk.at, trunk.at + 1, 2 * corner + room]);
  }
  // Signs inside the map need their room as well.
  for (const { stop, side, width: board } of ends) {
    if (!stop) continue;
    const distance = tail * 0.8 + board + 22;
    if (side < 0 && stop.at > 0) apart.push([stop.at - 1, stop.at, distance]);
    if (side > 0 && stop.at < lastColumn)
      apart.push([stop.at, stop.at + 1, distance]);
  }
  const tight = [padLeft];
  for (let at = 1; at <= lastColumn; at += 1)
    tight[at] = Math.max(
      ...apart
        .filter(([, to]) => to === at)
        .map(([from, , d]) => tight[from] + d)
    );
  const spare = width - padRight - tight[lastColumn];
  if (spare < 0) return null;
  const step = Math.max(0, ...apart.map(([from, to, d]) => d / (to - from)));
  const even = padLeft + padRight + step * lastColumn <= width;
  const widest = Math.max(step, size * 8.6);
  let xs: number[];
  if (even) {
    const wish = lastColumn
      ? Math.min(widest, (width - padLeft - padRight) / lastColumn)
      : 0;
    xs = tight.map((_, at) => at * wish);
  } else {
    xs = tight.map((x, at) => x - padLeft + (spare * at) / lastColumn);
  }
  // Centre the stations, but never push a sign over the edge.
  const total = xs[lastColumn];
  const start = Math.max(
    padLeft,
    Math.min(width - padRight - total, (width - total) / 2)
  );
  xs = xs.map(x => x + start);

  // ---- Lanes: labels hang below a station, exits stand above it
  const beam = stroke + 3;
  const offsets = (s: { id: string; lines: string[] }) =>
    s.lines.map(line => slots(s.id, line) * beam);
  const reach = Array.from({ length: placed.lanes }, () => ({
    up: r + 6,
    down: r + 6,
  }));
  for (const s of plan.stations) {
    const row = reach[placed.stops.get(s.id)!.lane];
    row.up = Math.max(
      row.up,
      -Math.min(...offsets(s)) + r + (labels.get(s.id)!.exit ? 52 : 6)
    );
    row.down = Math.max(
      row.down,
      Math.max(...offsets(s)) + r + size * 0.98 + lead + detail * 0.3
    );
  }
  const ys: number[] = [];
  reach.forEach(({ up }, lane) => {
    ys.push(
      lane
        ? ys[lane - 1] + Math.max(size * 2.4, reach[lane - 1].down + up + 10)
        : up + 4
    );
  });
  const height = ys.at(-1)! + reach.at(-1)!.down + 6;

  const drawn = drawTracks(plan, placed, {
    mode: 'wide',
    u: at => xs[at],
    v: lane => ys[lane],
    gap: (at, move) => {
      const limits = (air: number): Point => [
        Math.max(
          xs[at] + minimum,
          ...spots
            .filter(s => s.at <= at)
            .map(s => xs[s.at] + beside(s, [move]) + air)
        ),
        Math.min(
          xs[at + 1] - minimum,
          ...spots
            .filter(s => s.at > at)
            .map(s => xs[s.at] - beside(s, [move]) - air)
        ),
      ];
      return {
        slant: limits(3 - relief),
        steep: limits(stroke / 2 + 4),
        corner: [xs[at] + minimum, xs[at + 1] - minimum],
      };
    },
    cut: Math.min(24, r + size * 0.26 - stroke * 0.2 + 2),
    stroke,
  });

  const stops = plan.stations.map((s, i): DrawnStop => {
    const { at, lane, below } = spots[i];
    const full = labels.get(s.id)!;
    const label = details ? full : { ...full, detail: '' };
    const own = offsets(s);
    const [top, bottom] = [
      ys[lane] + Math.min(...own),
      ys[lane] + Math.max(...own),
    ];
    const x = xs[at];
    const name = bottom + r + size * 0.98;
    const exitWidth = textWidth(label.exit, EXIT, 'bold') + 20;
    const roof = label.exit ? 50 : 8;
    return {
      id: s.id,
      x,
      y: (top + bottom) / 2,
      marker: {
        x: x - r,
        y: top - r,
        width: 2 * r,
        height: bottom - top + 2 * r,
        radius: r,
      },
      label,
      text: { x, name, detail: name + lead, anchor: 'middle' },
      exit: label.exit
        ? {
            x: x - exitWidth / 2,
            y: top - r - 48,
            width: exitWidth,
            height: 27,
            stem: `M${x} ${top - r}V${top - r - 21}`,
          }
        : null,
      hit: {
        x: x - below,
        y: top - r - roof,
        width: 2 * below,
        height: name + lead + detail * 0.3 + 4 - (top - r - roof),
      },
    };
  });

  // ---- Signs: at a free end, otherwise on the longest straight piece
  const signs: Sign[] = [];
  const tracks: DrawnTrack[] = drawn.tracks.map(({ key, track, d }) => ({
    key,
    track,
    d,
  }));
  const board = sign * 1.5;
  for (const e of ends) {
    let centre: Point | null = null;
    if (e.id && e.stop) {
      const { at, lane } = e.stop;
      const y = ys[lane] + slots(e.id, e.line) * beam;
      const inner = e.side < 0 ? at > 0 : at < lastColumn;
      const x = xs[at] + e.side * (inner ? tail * 0.8 : tail);
      tracks.push({
        key: `${e.line}|end`,
        track: { line: e.line, from: e.id, to: e.id },
        d: `M${xs[at]} ${y}H${x}`,
      });
      centre = [x + (e.side * e.width) / 2, y];
    } else {
      centre = freePiece(
        e.line,
        drawn.tracks,
        e.width,
        board,
        spots.map(s => xs[s.at]),
        r
      );
    }
    if (centre)
      signs.push({
        line: e.line,
        name: e.name,
        x: centre[0] - e.width / 2,
        y: centre[1] - board / 2,
        width: e.width,
        height: board,
      });
  }

  return {
    mode: 'wide',
    width,
    height,
    stroke,
    size: { name: size, detail, exit: EXIT, sign },
    tracks,
    trains: drawn.trains,
    stops,
    signs,
  };
};

// -------------------------------------------------------------- narrow screens

const tall = (
  plan: Plan,
  placed: Placed,
  labels: Map<string, Label>,
  screen: number
): Drawing => {
  // On wide screens the same picture, only larger and in the middle.
  const f = screen >= NARROW ? 1.25 : 1;
  const inner = Math.min(screen, 640 * f);
  const pad = 16 + (screen - inner) / 2;
  const slots = sideBySide(plan, placed);

  // ---- Lanes: whatever shares a row keeps its distance
  const lanesFor = (stroke: number) => {
    const [r, beam] = [stroke * 0.95, stroke + 3];
    const rows: { lane: number; left: number; right: number }[][] = Array.from(
      { length: placed.length },
      () => []
    );
    for (const s of plan.stations) {
      const { at, lane } = placed.stops.get(s.id)!;
      const own = s.lines.map(line => slots(s.id, line) * beam);
      rows[at].push({
        lane,
        left: Math.min(...own) - r - stroke * 0.17,
        right: Math.max(...own) + r + stroke * 0.17,
      });
    }
    for (const { track, spots } of placed.runs) {
      const half = track.line === null ? stroke * 0.21 : stroke / 2;
      for (const { at, lane } of spots.slice(1, -1)) {
        // It may be level with the station it left or the one it reaches.
        const beside = [track.from, track.to]
          .filter(id => placed.stops.get(id)!.lane === lane)
          .map(id => slots(id, track.line) * beam);
        rows[at].push({
          lane,
          left: Math.min(0, ...beside) - half,
          right: Math.max(0, ...beside) + half,
        });
      }
    }
    const xs = Array.from({ length: placed.lanes }, () => 0);
    for (let lane = 0; lane < placed.lanes; lane += 1) {
      if (lane) xs[lane] = xs[lane - 1] + stroke + 9;
      for (const row of rows)
        for (const item of row) {
          if (item.lane !== lane) continue;
          xs[lane] = Math.max(xs[lane], -item.left);
          for (const other of row)
            if (other.lane < lane)
              xs[lane] = Math.max(
                xs[lane],
                xs[other.lane] + other.right + 5 - item.left
              );
        }
    }
    const right = Math.max(
      ...rows.flat().map(({ lane, right: edge }) => xs[lane] + edge)
    );
    return { stroke, r, beam, xs, right };
  };
  // Many lanes get thinner tracks, so that the names keep their room.
  const { stroke, r, beam, xs, right } = [11, 9.5, 8, 6.5, 5]
    .map(thick => lanesFor(thick * f))
    .find((lanes, i) => lanes.right <= inner * 0.4 || i === 4)!;
  // Beyond that the map gets wider than the screen and scrolls sideways.
  const width = Math.max(screen, 2 * pad + right + 150);
  const v = (lane: number) => pad + xs[lane];

  // ---- Signs of all lines on top, wrapped like words
  const sign = 15 * f;
  const signs: Sign[] = [];
  let [x, y] = [pad, 12];
  for (const { id, name } of plan.lines) {
    const text = shorten(name, MAX_NAME);
    const w = textWidth(text, sign, 'bold') + 16 * f;
    if (x > pad && x + w > width - pad) [x, y] = [pad, y + 32 * f];
    signs.push({ line: id, name: text, x, y, width: w, height: 26 * f });
    x += w + 6 * f;
  }

  // ---- Rows: a little more space where many lines change lanes at once
  const row = (placed.length > 8 ? 66 : 80) * f;
  const trunks = [...trunksOf(placed.runs, slots).values()];
  const us = [y + (26 + 34) * f];
  for (let at = 0; at < placed.length - 1; at += 1) {
    const here = trunks.filter(trunk => trunk.at === at);
    const most = Math.max(
      1,
      ...here.map(trunk => here.filter(other => meet(other, trunk)).length)
    );
    us.push(
      us[at] +
        Math.max(row, 2 * r + stroke + 26 * f + (most - 1) * (stroke + 5))
    );
  }
  const u = (at: number) => us[at];
  const drawn = drawTracks(plan, placed, {
    mode: 'tall',
    u,
    v,
    gap: at => {
      const free: Point = [u(at) + r + 3, u(at + 1) - r - 3];
      const middle: Point = [
        free[0] + stroke / 2 + 1,
        free[1] - stroke / 2 - 1,
      ];
      return { slant: free, steep: middle, corner: free };
    },
    cut: 24,
    stroke,
  });

  // ---- Labels right of all tracks, as large as the longest name allows
  const [detail, exit] = [14 * f, 14 * f];
  const textX = pad + right + 14 * f;
  const room = width - pad - textX;
  const longest = Math.max(
    ...[...labels.values()].map(l =>
      textWidth(shorten(l.name, MAX_NAME), 1, 'name')
    )
  );
  const size = Math.max(19 * f, Math.min(25 * f, room / longest));

  const stops = plan.stations.map((s): DrawnStop => {
    const spot = placed.stops.get(s.id)!;
    const label = labels.get(s.id)!;
    const own = s.lines.map(line => slots(s.id, line) * beam);
    const [left, end] = [
      v(spot.lane) + Math.min(...own),
      v(spot.lane) + Math.max(...own),
    ];
    const cy = u(spot.at);
    const exitLabel = fit(label.exit, room - 20, exit, 'bold');
    const exitWidth = exitLabel && textWidth(exitLabel, exit, 'bold') + 20;
    const name = fit(label.name, room, size, 'name');
    // The exit stands next to the name, or below if the name is too long.
    const beside =
      !exitWidth || textWidth(name, size, 'name') + 14 + exitWidth <= room;
    const second = fit(
      label.detail,
      exitWidth && !beside ? room - exitWidth - 10 : room,
      detail,
      'text'
    );
    // Better no detail than three letters of it.
    const readable =
      second === label.detail || (second.length > 7 && second.length < 99);
    return {
      id: s.id,
      x: (left + end) / 2,
      y: cy,
      marker: {
        x: left - r,
        y: cy - r,
        width: end - left + 2 * r,
        height: 2 * r,
        radius: r,
      },
      label: { name, detail: readable ? second : '', exit: exitLabel },
      text: {
        x: textX,
        name: cy + 3 * f,
        detail: cy + 22 * f,
        anchor: 'start',
      },
      exit: exitWidth
        ? {
            x: width - pad - exitWidth,
            y: cy + (beside ? -15 : 7) * f,
            width: exitWidth,
            height: 26 * f,
            stem: '',
          }
        : null,
      hit: {
        x: pad - 12,
        y: cy - row * 0.46,
        width: width - 2 * pad + 24,
        height: row * 0.92,
      },
    };
  });

  return {
    mode: 'tall',
    width,
    height: u(placed.length - 1) + 44 * f,
    stroke,
    size: { name: size, detail, exit, sign },
    tracks: [
      ...drawn.tracks.map(({ key, track, d }) => ({ key, track, d })),
      // A line with a single station is only a short piece of track.
      ...plan.lines.flatMap(({ id }): DrawnTrack[] => {
        const on = plan.stations.filter(s => s.lines.includes(id));
        if (on.length !== 1) return [];
        const [{ id: only }] = on;
        const { at, lane } = placed.stops.get(only)!;
        const along = v(lane) + slots(only, id) * beam;
        return [
          {
            key: `${id}|end`,
            track: { line: id, from: only, to: only },
            d: `M${along} ${u(at) - 24 * f}V${u(at) + 24 * f}`,
          },
        ];
      }),
    ],
    trains: drawn.trains,
    stops,
    signs,
  };
};

// ------------------------------------------------------------------- both

/**
 * Stations of one line that hang on the same neighbour can also follow each
 * other. That makes the map longer and flatter.
 */
const nextInRow = (
  plan: Plan,
  tracks: Track[],
  placed: Placed
): Track | null => {
  const crowd = new Map<number, number>();
  for (const { at } of placed.stops.values())
    crowd.set(at, (crowd.get(at) ?? 0) + 1);
  const into = (id: string) => tracks.filter(t => t.to === id);
  const out = (id: string) => tracks.filter(t => t.from === id);
  let best: { track: Track; gain: number } | null = null;
  for (const a of plan.stations)
    for (const b of plan.stations) {
      if (a.id === b.id || out(b.id).length || !into(b.id).length) continue;
      const [first, second] = [
        placed.stops.get(a.id)!,
        placed.stops.get(b.id)!,
      ];
      if (first.at !== second.at) continue;
      const { line } = into(b.id)[0];
      if (line === null || !a.lines.includes(line)) continue;
      const parents = into(a.id).filter(t => t.line === line);
      if (
        !into(b.id).every(
          t => t.line === line && parents.some(p => p.from === t.from)
        )
      )
        continue;
      // Leaves go behind leaves, and only where it is crowded.
      const gain = (crowd.get(first.at) ?? 0) * 2 - out(a.id).length;
      if (!best || gain > best.gain)
        best = { track: { line, from: a.id, to: b.id }, gain };
    }
  return best?.track ?? null;
};

/**
 * On one line every station reaches every other anyway. A track that crosses
 * others can go as long as its line stays in one piece.
 */
const untangle = (tracks: Track[], placed: Placed): Track | null => {
  const runs = placed.runs.filter(run => tracks.includes(run.track));
  const pieces = runs.flatMap(({ track, spots }) =>
    spots.slice(1).map((s, i) => ({
      track,
      at: spots[i].at,
      a: spots[i].lane,
      b: s.lane,
    }))
  );
  const crossings = new Map<Track, number>();
  for (const p of pieces)
    for (const q of pieces)
      if (p.at === q.at && (p.a - q.a) * (p.b - q.b) < 0)
        crossings.set(p.track, (crossings.get(p.track) ?? 0) + 1);

  const spare = (track: Track) => {
    const seen = new Set([track.from]);
    const queue = [track.from];
    for (let i = 0; i < queue.length; i += 1)
      for (const t of tracks) {
        if (t === track || t.line !== track.line) continue;
        const next =
          t.from === queue[i] ? t.to : t.to === queue[i] ? t.from : null;
        if (next === null || seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    return seen.has(track.to);
  };
  const length = (track: Track) => {
    const [a, b] = [placed.stops.get(track.from)!, placed.stops.get(track.to)!];
    return Math.abs(a.at - b.at) + Math.abs(a.lane - b.lane);
  };
  return (
    [...crossings.keys()]
      .filter(track => track.line !== null && spare(track))
      .sort(
        (a, b) => crossings.get(b)! - crossings.get(a)! || length(b) - length(a)
      )[0] ?? null
  );
};

const MANY = 60;

/** Places the stations and takes out tracks that only get in the way. */
const arrange = (
  plan: Plan,
  place: typeof placeWide,
  extra: Track[] = []
): { placed: Placed; tracks: Track[] } => {
  const ids = plan.stations.map(s => s.id);
  const way = routes(plan, extra);
  let { tracks } = way;
  // A quick look shows what gets in the way, only then it is done properly.
  for (const tries of [8, 8, 24]) {
    const placed = place(ids, { tracks, level: way.level }, tries);
    const before = tracks.length;
    for (;;) {
      const useless = untangle(tracks, placed);
      if (!useless) break;
      tracks = tracks.filter(t => t !== useless);
    }
    if (tracks.length === before && tries > 8) return { placed, tracks };
  }
  return {
    placed: place(ids, { tracks, level: way.level }, 24),
    tracks,
  };
};

interface Store {
  wide: { placed: Placed; tracks: Track[] }[];
  /** Stations that follow each other although nothing demands it. */
  extra: Track[];
  tall?: Placed;
}

/** Placing is the slow part and depends on the plan alone. */
const stores = new WeakMap<Plan, Store>();
const ROUNDS = 6;

const storeOf = (plan: Plan): Store => {
  const store = stores.get(plan) ?? { wide: [], extra: [] };
  stores.set(plan, store);
  return store;
};

/** From compact to long and flat. */
const variants = function* (plan: Plan): Generator<Placed> {
  const { wide: done, extra } = storeOf(plan);
  for (let round = 0; round < ROUNDS; round += 1) {
    if (round === done.length) {
      const last = done.at(-1);
      const next = last && nextInRow(plan, last.tracks, last.placed);
      if (last && !next) return;
      if (next) extra.push(next);
      done.push(arrange(plan, placeWide, extra));
    }
    yield done[round].placed;
  }
};

/** Sizes to try, from comfortable to just readable. */
const SIZES = [
  ...Array.from({ length: 17 }, (_, i) => ({ size: 38 - i, details: true })),
  ...Array.from({ length: 11 }, (_, i) => ({ size: 28 - i, details: false })),
];

/** The whole map for a given space. `height` is a wish, `width` a limit. */
export const draw = (
  plan: Plan,
  labels: Map<string, Label>,
  width: number,
  height: number
): Drawing => {
  const short = new Map(
    [...labels].map(([id, l]) => [
      id,
      {
        name: shorten(l.name, MAX_NAME),
        detail: shorten(l.detail, MAX_DETAIL),
        exit: shorten(l.exit, MAX_EXIT),
      },
    ])
  );

  if (width >= NARROW && plan.stations.length <= MANY) {
    let best: { drawing: Drawing; score: number } | null = null;
    for (const placed of variants(plan)) {
      let fits = false;
      for (const { size, details } of SIZES) {
        const drawing = wide(plan, placed, short, width, size, details);
        if (!drawing) continue;
        fits = true;
        const over = Math.max(0, drawing.height / height - 1);
        const score = size - (details ? 0 : 5) - over * 150;
        if (!best || score > best.score + 0.5) best = { drawing, score };
        if (!over) break;
      }
      // Every further variant is longer still.
      if (!fits || (best && best.score >= 27)) break;
    }
    if (best && best.score > -8) return best.drawing;
  }
  const store = storeOf(plan);
  store.tall ??= arrange(plan, placeTall).placed;
  return tall(plan, store.tall, labels, width);
};
