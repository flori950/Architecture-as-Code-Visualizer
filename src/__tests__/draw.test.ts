import { describe, expect, it } from 'vitest';
import { examples } from '../examples';
import { draw, type Box, type Drawing, type Label } from '../map/draw';
import { textWidth } from '../map/metrics';
import { readPlan } from '../model/read';
import type { Look, Plan } from '../model/types';

const labelsOf = (plan: Plan) =>
  new Map<string, Label>(
    plan.stations.map(s => [
      s.id,
      {
        name: s.name,
        detail: s.detail,
        exit: s.exits.length
          ? `Ausgang ${s.exits.map(e => e.label).join(', ')}`
          : '',
      },
    ])
  );

const textBox = (
  x: number,
  baseline: number,
  width: number,
  size: number,
  anchor: string
): Box => ({
  x: anchor === 'middle' ? x - width / 2 : x,
  y: baseline - size * 0.72,
  width,
  height: size * 0.72,
});

/** Everything a reader has to be able to see, with its owner. */
const things = ({ stops, signs, size }: Drawing) => [
  ...stops.flatMap(s => [
    { what: `Marker ${s.id}`, owner: s.id, box: s.marker as Box },
    {
      what: `Name ${s.id}`,
      owner: s.id,
      box: textBox(
        s.text.x,
        s.text.name,
        textWidth(s.label.name, size.name, 'name'),
        size.name,
        s.text.anchor
      ),
    },
    ...(s.label.detail
      ? [
          {
            what: `Detail ${s.id}`,
            owner: s.id,
            box: textBox(
              s.text.x,
              s.text.detail,
              textWidth(s.label.detail, size.detail, 'text'),
              size.detail,
              s.text.anchor
            ),
          },
        ]
      : []),
    ...(s.exit ? [{ what: `Exit ${s.id}`, owner: s.id, box: s.exit }] : []),
  ]),
  ...signs.map(s => ({ what: `Sign ${s.line}`, owner: s.line, box: s as Box })),
];

const overlap = (a: Box, b: Box, air = 0) =>
  a.x < b.x + b.width + air &&
  b.x < a.x + a.width + air &&
  a.y < b.y + b.height + air &&
  b.y < a.y + a.height + air;

type Point = [number, number];

/** The points of a path that only uses M, L, Q, H and V. */
const pointsOf = (d: string): Point[] => {
  const points: Point[] = [];
  for (const [, command, rest] of d.matchAll(/([MLQHV])([^MLQHV]*)/g)) {
    const n = rest
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const [x, y] = points.at(-1) ?? [0, 0];
    if (command === 'H') points.push([n[0], y]);
    else if (command === 'V') points.push([x, n[0]]);
    else if (command === 'Q')
      for (const t of [0.25, 0.5, 0.75, 1])
        points.push([
          (1 - t) ** 2 * x + 2 * t * (1 - t) * n[0] + t * t * n[2],
          (1 - t) ** 2 * y + 2 * t * (1 - t) * n[1] + t * t * n[3],
        ]);
    else points.push([n[0], n[1]]);
  }
  return points;
};

/** Does the track, as thick as it is drawn, touch the box? */
const touches = (points: Point[], box: Box, thick: number): boolean => {
  const grown = {
    x: box.x - thick / 2,
    y: box.y - thick / 2,
    width: box.width + thick,
    height: box.height + thick,
  };
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1], points[i]];
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2) || 1;
    for (let s = 0; s <= steps; s += 1) {
      const x = a[0] + ((b[0] - a[0]) * s) / steps;
      const y = a[1] + ((b[1] - a[1]) * s) / steps;
      if (overlap({ x, y, width: 0, height: 0 }, grown)) return true;
    }
  }
  return false;
};

/** Points along a track, one every two pixels. */
const walk = (points: Point[]): Point[] =>
  points.flatMap((b, i) => {
    const a = points[i - 1];
    if (!a) return [b];
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2) || 1;
    return Array.from({ length: steps }, (_, s): Point => [
      a[0] + ((b[0] - a[0]) * (s + 1)) / steps,
      a[1] + ((b[1] - a[1]) * (s + 1)) / steps,
    ]);
  });

/** Lines may cross, but never run on top of each other. */
const hidden = ({ tracks, stroke }: Drawing): string[] => {
  const found: string[] = [];
  const lines = tracks
    .filter(t => t.track.line !== null)
    .map(t => ({ ...t, points: walk(pointsOf(t.d)) }));
  for (const a of lines)
    for (const b of lines) {
      if (a.track.line === b.track.line || a.key < b.key) continue;
      const cells = new Set(
        b.points.map(([x, y]) => `${Math.round(x / 4)}|${Math.round(y / 4)}`)
      );
      let run = 0;
      for (const [x, y] of a.points) {
        const [cx, cy] = [Math.round(x / 4), Math.round(y / 4)];
        run = cells.has(`${cx}|${cy}`) ? run + 2 : 0;
        if (run > stroke * 2) {
          found.push(`${a.key} lies on ${b.key} near ${x | 0}, ${y | 0}`);
          break;
        }
      }
    }
  return found;
};

/** All places where one thing covers another. */
const problems = (drawing: Drawing): string[] => {
  const found: string[] = [];
  const all = things(drawing);
  const { width, height, tracks, stroke } = drawing;
  all.forEach((a, i) => {
    if (
      a.box.x < 0 ||
      a.box.y < 0 ||
      a.box.x + a.box.width > width + 0.5 ||
      a.box.y + a.box.height > height + 0.5
    )
      found.push(`${a.what} leaves the map`);
    for (const b of all.slice(i + 1))
      if (overlap(a.box, b.box)) found.push(`${a.what} covers ${b.what}`);
  });
  const lines = tracks.map(t => ({ ...t, points: pointsOf(t.d) }));
  for (const { what, box, owner } of all) {
    if (/^(Marker|Sign)/.test(what)) continue;
    for (const { key, track, points } of lines) {
      const thick = track.line === null ? stroke * 0.42 : stroke;
      if (touches(points, box, thick - 1))
        found.push(`Track ${key} runs through ${what} (${owner})`);
    }
  }
  // Nobody may drive through a station without stopping there.
  for (const { id, marker } of drawing.stops)
    for (const { key, track, points } of lines)
      if (
        track.from !== id &&
        track.to !== id &&
        touches(points, marker, stroke - 1)
      )
        found.push(`Track ${key} passes through station ${id}`);
  return found;
};

const WIDTHS = [320, 360, 390, 720, 820, 979, 1024, 1280, 1440, 1920, 2560];

describe('bundled examples', () => {
  for (const { id, content } of examples)
    for (const width of WIDTHS)
      it(`${id} is readable at ${width} px`, () => {
        const plan = readPlan(content);
        const drawing = draw(plan, labelsOf(plan), width, 520);
        expect([...problems(drawing), ...hidden(drawing)]).toEqual([]);
        expect(drawing.stops).toHaveLength(plan.stations.length);
      });
});

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const NAMES =
  'web api auth cart checkout payment-service notification-worker db redis search-index queue mailer a immich-machine-learning reporting gateway billing s3 metrics scheduler'.split(
    ' '
  );
const LOOKS: Look[] = ['web', 'app', 'job', 'queue', 'cache', 'db', 'files'];

/** Any network, also ones no sane person would write. */
const invent = (seed: number): Plan => {
  const rand = random(seed + 1);
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];
  const size = 1 + Math.floor(rand() * 22);
  const lines = Array.from({ length: 1 + Math.floor(rand() * 5) }, (_, i) => ({
    id: `line-${i}`,
    name: pick(['frontend', 'backend', 'default', 'data', 'monitoring-net']),
  }));
  const stations = Array.from({ length: size }, (_, i) => {
    const own = lines.filter(() => rand() < 0.35).map(l => l.id);
    return {
      id: `s${i}`,
      name: `${pick(NAMES)}${i > 9 ? `-${i}` : ''}`,
      detail: pick(['', 'node:24-alpine', 'postgres:18', 'my-own-image:1.2.3']),
      look: pick(LOOKS),
      lines: own.length ? own : [pick(lines).id],
      exits:
        rand() < 0.25
          ? [{ label: pick(['80', '443', '80, 443']), range: [1, 1] as const }]
          : [],
      copies: 1,
      range: [1, 1] as const,
    };
  });
  const needs = Array.from({ length: Math.floor(size * rand() * 2.2) }, () => ({
    from: pick(stations).id,
    to: pick(stations).id,
  })).filter(n => n.from !== n.to);
  return {
    format: 'compose',
    stations,
    lines: lines.filter(l => stations.some(s => s.lines.includes(l.id))),
    needs,
    findings: [],
  } as unknown as Plan;
};

describe('any network', () => {
  it('keeps every label readable and every line visible', () => {
    const bad: string[] = [];
    let covered = 0;
    for (let seed = 0; seed < 90; seed += 1) {
      const plan = invent(seed);
      for (const width of [360, 820, 1280, 1700]) {
        const drawing = draw(plan, labelsOf(plan), width, 520);
        const where = `network ${seed} at ${width} px: `;
        bad.push(...problems(drawing).map(text => where + text));
        const lines = hidden(drawing);
        if (drawing.mode === 'wide')
          bad.push(...lines.map(text => where + text));
        else covered += Math.min(1, lines.length);
      }
    }
    expect(bad).toEqual([]);
    // Very dense inventions may still squeeze two lines on a phone.
    expect(covered).toBeLessThan(5);
  }, 60_000);
});
