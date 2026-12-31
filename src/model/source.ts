import {
  isMap,
  isPair,
  isScalar,
  isSeq,
  LineCounter,
  Pair,
  parseAllDocuments,
  Scalar,
  visit,
  YAMLMap,
  type CollectionTag,
  type Document,
  type Node,
  type ScalarTag,
  type YAMLSeq,
} from 'yaml';
import { ReadError, type Range } from './types';

export type Path = (string | number)[];

/** One YAML or JSON document as plain values that still know their lines. */
export interface Source {
  value: unknown;
  range: Range;
  /** Lines of the entry at `path`, or of the closest parent that exists. */
  at: (path: Path) => Range;
}

/**
 * CloudFormation's short forms, turned into the long form that its JSON
 * templates use: `!Ref a` → `{ Ref: 'a' }`, `!Sub x` → `{ 'Fn::Sub': 'x' }`.
 * Other formats never contain these tags, so they are always switched on.
 */
const INTRINSICS =
  'Ref Condition Sub GetAtt Join Select Split If Equals And Or Not FindInMap Base64 Cidr GetAZs ImportValue Transform ToJsonString Length'.split(
    ' '
  );

const longName = (name: string) =>
  name === 'Ref' || name === 'Condition' ? name : `Fn::${name}`;

const wrap = (name: string, node: unknown) => {
  const map = new YAMLMap();
  map.items.push(new Pair(new Scalar(longName(name)), node));
  return map;
};

const intrinsicTags: (ScalarTag | CollectionTag)[] = INTRINSICS.flatMap(
  (name): (ScalarTag | CollectionTag)[] => [
    {
      tag: `!${name}`,
      // `!GetAtt Resource.Attribute` is the only one that becomes a list.
      resolve: (text: string) => ({
        [longName(name)]:
          name === 'GetAtt'
            ? [
                text.slice(0, text.indexOf('.')),
                text.slice(text.indexOf('.') + 1),
              ]
            : text,
      }),
    },
    {
      tag: `!${name}`,
      collection: 'seq',
      resolve: (seq: YAMLMap.Parsed | YAMLSeq.Parsed) => wrap(name, seq),
    },
    {
      tag: `!${name}`,
      collection: 'map',
      resolve: (map: YAMLMap.Parsed | YAMLSeq.Parsed) => wrap(name, map),
    },
  ]
);

/** Reads all documents of a YAML or JSON text. Throws on the first mistake. */
export const readYaml = (text: string): Source[] => {
  const lines = new LineCounter();
  const docs = parseAllDocuments(text, {
    lineCounter: lines,
    merge: true,
    customTags: tags => [...tags, ...intrinsicTags],
    logLevel: 'silent',
  });
  if (!Array.isArray(docs)) return [];

  const lineOf = (offset: number) => lines.linePos(offset).line;
  const span = (from: number, to: number): Range => {
    // `to` points behind the last character, which may be the next line.
    let end = to;
    while (end > from + 1 && /\s/.test(text[end - 1])) end -= 1;
    return [lineOf(from), lineOf(Math.max(from, end - 1))];
  };

  return docs.flatMap(doc => {
    const error = doc.errors[0];
    if (error) {
      throw new ReadError(
        'syntax',
        error.linePos?.[0].line ?? lineOf(error.pos[0]),
        error.code
      );
    }
    const value = valueOf(doc, lineOf);
    if (value === null || typeof value !== 'object') return [];
    const node = doc.contents as Node;
    const [from, to] = node.range ?? [0, text.length, text.length];
    const range = span(from, to);
    return [{ value, range, at: (path: Path) => at(doc, path, range, span) }];
  });
};

const valueOf = (
  doc: Document,
  lineOf: (offset: number) => number
): unknown => {
  try {
    // Large Compose files repeat their settings some thousand times. Beyond
    // that somebody only wants to freeze the page.
    return doc.toJS({ maxAliasCount: 100_000 });
  } catch {
    let line: number | undefined;
    visit(doc, {
      Alias: (_key, alias) => {
        if (alias.resolve(doc) || !alias.range) return undefined;
        line = lineOf(alias.range[0]);
        return visit.BREAK;
      },
    });
    throw new ReadError('syntax', line, 'BAD_ALIAS');
  }
};

const at = (
  doc: Document,
  path: Path,
  whole: Range,
  span: (from: number, to: number) => Range
): Range => {
  let node: unknown = doc.contents;
  let found = whole;
  for (const key of path) {
    let next: unknown;
    let start: number | undefined;
    if (isMap(node)) {
      const pair = node.items.find(
        item =>
          isPair(item) &&
          isScalar(item.key) &&
          String(item.key.value) === String(key)
      );
      if (!pair) return found;
      start = (pair.key as Scalar).range?.[0];
      next = pair.value;
    } else if (isSeq(node)) {
      next = node.items[Number(key)];
      start = (next as Node | undefined)?.range?.[0];
    }
    if (start === undefined) return found;
    found = span(start, (next as Node | null)?.range?.[1] ?? start + 1);
    node = next;
  }
  return found;
};

export type Dict = Record<string, unknown>;

export const isDict = (value: unknown): value is Dict =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export const dict = (value: unknown): Dict => (isDict(value) ? value : {});
export const list = (value: unknown): unknown[] =>
  value === null || value === undefined
    ? []
    : Array.isArray(value)
      ? value
      : [value];
export const text = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : '';
